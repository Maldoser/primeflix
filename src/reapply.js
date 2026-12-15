import { decrypt } from './crypto.js';
import { config } from './config.js';
import { getAddonCollection, setAddonCollection } from './stremio.js';
import { buildAddon, defaultConfigFor } from './catalog.js';
import { removalReason, removalLabel } from './cleanup.js';
import { ensureRenewalAddon, renewalNeedsUpdate } from './renewal.js';
import * as store from './db.js';

/** Addons que o site instala e que podem ser trocados em lote. */
const MANAGED_KEYS = ['conteudo', 'catalogos', 'fontes', 'frost', 'adulto'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function managedDefs(email = '') {
  const defs = [];
  for (const key of MANAGED_KEYS) {
    try {
      const url = buildAddon(key, defaultConfigFor(key), { email }).manifestUrl;
      defs.push({ key, url });
    } catch {
      /* definicao invalida: ignora */
    }
  }
  return defs;
}

/**
 * Acha o addon gerenciado correspondente.
 * No nosso dominio o host e o mesmo da renovacao, entao o caminho decide.
 */
function managedFor(url, defs) {
  if (typeof url !== 'string' || !url) return null;

  if (url.startsWith(`${config.publicUrl}/addon/`)) {
    if (url.startsWith(`${config.publicUrl}/addon/frost/`)) {
      return defs.find((item) => item.key === 'frost') || null;
    }
    return null;
  }

  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    return null;
  }
  return (
    defs.find((item) => {
      try {
        return new URL(item.url).host === host;
      } catch {
        return false;
      }
    }) || null
  );
}

function authKeyOf(subscription) {
  if (!subscription?.auth_key_encrypted) return null;
  try {
    return decrypt(subscription.auth_key_encrypted);
  } catch {
    return null;
  }
}

/**
 * Monta a nova colecao: troca somente os addons do site pelo endereco atual,
 * mantendo intactos os addons que o cliente instalou por conta propria.
 * Addon que o cliente removeu nao volta.
 */
export function planCollection(collection, email = '') {
  const defs = managedDefs(email);
  const seen = new Set();
  const next = [];
  const swaps = [];
  const removed = [];

  for (const addon of collection) {
    const reason = removalReason(addon);
    if (reason) {
      removed.push({ key: reason, title: removalLabel(addon, reason) });
      continue;
    }

    const url = addon?.transportUrl || addon?.url || '';
    const managed = managedFor(url, defs);
    if (managed) {
      // O frost carrega a preferencia de idioma na propria URL: nao reescreve.
      if (managed.key === 'frost') {
        next.push(addon);
        continue;
      }
      if (url !== managed.url) swaps.push({ key: managed.key, from: url, to: managed.url });
      if (seen.has(managed.url)) continue;
      seen.add(managed.url);
      next.push({ ...addon, transportUrl: managed.url, url: managed.url });
      continue;
    }

    if (seen.has(url)) continue;
    seen.add(url);
    next.push(addon);
  }

  return {
    addons: next,
    changed: swaps.length + removed.length,
    swaps,
    removed
  };
}

/**
 * Reaplica os addons do site nas assinaturas ativas e nos testes em andamento.
 * dryRun: so mostra o que mudaria, sem escrever nada.
 */
export async function reapplyAddonCollection({ dryRun = false, onProgress = null } = {}) {
  const subscriptions = store
    .listSubscriptions()
    .filter((item) => item.status === 'active');
  const trials = store.listTrials().filter((item) => item.status === 'active');

  const accounts = [
    ...subscriptions.map((item) => ({ account: item, isTrial: false })),
    ...trials.map((item) => ({ account: item, isTrial: true }))
  ];

  const report = {
    dryRun,
    auto: autoReapplyEnabled(),
    urls: managedAddonUrls(),
    total: accounts.length,
    subscriptions: subscriptions.length,
    trials: trials.length,
    skipped: [],
    updated: [],
    unchanged: [],
    failed: []
  };

  for (const { account: subscription, isTrial } of accounts) {
    const authKey = authKeyOf(subscription);
    if (!authKey) {
      report.skipped.push({ email: subscription.email, reason: 'sem chave guardada' });
      continue;
    }

    try {
      const collection = await getAddonCollection(authKey);
      const plan = planCollection(collection.addons, subscription.email);
      const renewalPending = renewalNeedsUpdate(collection.addons, subscription.email);

      if (!plan.changed && !renewalPending) {
        report.unchanged.push({ email: subscription.email, addons: plan.addons.length });
        continue;
      }

      if (!dryRun) {
        if (plan.changed) await setAddonCollection(authKey, plan.addons);
        if (renewalPending) {
          await ensureRenewalAddon(authKey, subscription.email);
        }
        if (!isTrial) store.markSubscriptionError(subscription.email, null);
      }

      report.updated.push({
        email: subscription.email,
        trial: isTrial,
        changed: plan.changed + (renewalPending ? 1 : 0),
        addons: plan.addons.length,
        swaps: plan.swaps,
        removed: plan.removed,
        renewal: renewalPending
      });
      if (onProgress) onProgress(report);
      // Uma conta por vez, com respiro, para nao derrubar a API.
      if (!dryRun) await sleep(1200);
    } catch (error) {
      const message = error?.message || String(error);
      report.failed.push({ email: subscription.email, trial: isTrial, error: message });
      if (!dryRun && !isTrial) {
        store.markSubscriptionError(subscription.email, `Reaplicar: ${message}`);
      }
    }
  }

  if (!dryRun) {
    console.log(
      `[reaplicar] ${report.updated.length} atualizada(s), ` +
        `${report.unchanged.length} sem mudanca, ${report.failed.length} falha(s)`
    );
  }

  return report;
}

export function managedAddonUrls() {
  return managedDefs().map((item) => item.url);
}

export function addonSignature() {
  return managedAddonUrls().join('|');
}

/**
 * Liga por padrao. Para desligar, basta AUTO_REAPPLY=false no deploy.
 */
export function autoReapplyEnabled() {
  const raw = String(process.env.AUTO_REAPPLY ?? '').trim().toLowerCase();
  return !['false', '0', 'off', 'nao', 'não'].includes(raw);
}

/**
 * Roda sozinho quando o endereco dos addons do site muda (mudanca de codigo,
 * troca de host, addon novo). Mudanca de versao do manifesto nao conta:
 * nesse caso o cliente ja recebe a versao nova sem reinstalar nada.
 */
export async function maybeAutoReapply() {
  if (!autoReapplyEnabled()) {
    return { skipped: 'auto desligado' };
  }

  const signature = addonSignature();
  const last = store.getMeta('reapply_signature');
  if (last === signature) return { skipped: 'sem mudanca de endereco' };

  // Nao mexe em conta nenhuma se a maioria dos addons esta fora do ar.
  const health = store.listAddonHealth();
  const down = health.filter((item) => !item.ok && item.consecutive_failures >= 2);
  if (down.length > 1) {
    console.log(`[reaplicar] adiado: ${down.length} addons fora do ar`);
    return { skipped: 'addons fora do ar' };
  }

  const report = await reapplyAddonCollection({ dryRun: false });
  if (report.failed.length === 0) {
    store.setMeta('reapply_signature', signature);
  } else {
    console.error(
      `[reaplicar] mantido pendente: ${report.failed.length} falha(s)`
    );
  }
  return report;
}
