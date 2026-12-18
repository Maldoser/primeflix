import { decrypt } from './crypto.js';
import { config } from './config.js';
import { getAddonCollection, setAddonCollection, fetchManifest } from './stremio.js';
import { addonCatalog, buildAddon, defaultConfigFor } from './catalog.js';
import {
  configsFromPreferences,
  normalizePreferences,
  disabledAddonKeys
} from './catalog.js';
import { findPlan, findLegacyPlan } from './plans.js';
import { removalReason, removalLabel } from './cleanup.js';
import { ensureRenewalAddon, renewalNeedsUpdate, renewalShouldLead } from './renewal.js';
import { frostLangFromUrl } from './frost.js';
import * as store from './db.js';

/** Addons que o site instala e que podem ser trocados em lote. */
const MANAGED_KEYS = ['conteudo', 'catalogos', 'fontes', 'frost', 'adulto', 'adulto2'];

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

/** Addons antigos que passaram a ser servidos pelo nosso dominio. */
const LEGACY_HOSTS = new Map([['dirty-pink.ers.pw', 'adulto']]);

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
    if (url.startsWith(`${config.publicUrl}/addon/adult/`)) {
      return defs.find((item) => item.key === 'adulto') || null;
    }
    if (url.startsWith(`${config.publicUrl}/addon/adult2/`)) {
      return defs.find((item) => item.key === 'adulto2') || null;
    }
    return null;
  }

  let host = '';
  try {
    host = new URL(url).host;
  } catch {
    return null;
  }

  const legacy = LEGACY_HOSTS.get(host);
  if (legacy) return defs.find((item) => item.key === legacy) || null;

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

/** Endereco atual do addon para esse cliente, preservando a escolha dele. */
function targetUrlFor(key, url, email, configs = {}) {
  const saved = configs && typeof configs[key] === 'object' ? configs[key] : {};
  if (key === 'frost') {
    const code = frostLangFromUrl(url) || 'pt-none';
    const fromUrl = { idiomaSecundario: code.split('-')[1] || 'none' };
    return buildAddon(
      'frost',
      { ...defaultConfigFor('frost'), ...fromUrl, ...saved },
      { email }
    ).manifestUrl;
  }
  return buildAddon(
    key,
    { ...defaultConfigFor(key), ...saved },
    { email }
  ).manifestUrl;
}

/** Escolhas guardadas no banco, se existirem. */
function configsOf(row) {
  try {
    const parsed = JSON.parse(row?.configs_json || 'null');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Preferencia da conta. Quem comecou no teste e depois assinou pode ter as
 * escolhas so na linha do teste: nesse caso elas valem para a assinatura.
 */
function accountPreferences(account) {
  const own = configsOf(account);
  if (Object.keys(own).length) return normalizePreferences(own);
  const trial = store.getTrialByEmail(account.email);
  const fromTrial = configsOf(trial);
  return Object.keys(fromTrial).length ? normalizePreferences(fromTrial) : null;
}

function authKeyOf(subscription) {
  if (!subscription?.auth_key_encrypted) return null;
  try {
    return decrypt(subscription.auth_key_encrypted);
  } catch {
    return null;
  }
}

/** Addons que o plano entrega. Os +18 so entram quando o cliente ligou. */
function planKeysFor(planId, prefs = null) {
  const plan = findPlan(planId) || findLegacyPlan(planId);
  if (!plan) return [];
  const adultoOn = prefs?.adulto === true;
  return plan.addons.filter((key) => {
    if (!addonCatalog[key]) return false;
    if (key === 'adulto' || key === 'adulto2') return adultoOn;
    return true;
  });
}

/**
 * Monta a nova colecao: troca somente os addons do site pelo endereco atual,
 * mantendo intactos os addons que o cliente instalou por conta propria.
 * Addon do plano que faltou na instalacao entra agora, sem o cliente ver.
 */
function isRenewalAddon(addon) {
  const url = addon?.transportUrl || addon?.url || '';
  return typeof url === 'string' && url.startsWith(`${config.publicUrl}/addon/renovar/`);
}

/** Quanto antes do vencimento o aviso de renovacao sobe para o topo. */
const renewalGoesTop = (email) => renewalShouldLead(email);

/**
 * Ordem final da colecao: os addons do plano na ordem de importancia
 * (TV ao vivo, filmes, fontes, catalogos), o resto no fim e o aviso de
 * renovacao no topo quando o vencimento esta chegando.
 * O Stremio lista as fontes nessa mesma ordem.
 */
export function orderCollection(addons, email = '', planId = '') {
  const defs = managedDefs(email);
  const order = planKeysFor(planId);
  const renewal = [];
  const managed = new Map();
  const rest = [];

  for (const addon of addons) {
    if (isRenewalAddon(addon)) {
      renewal.push(addon);
      continue;
    }
    const url = addon?.transportUrl || addon?.url || '';
    const found = managedFor(url, defs);
    if (found) {
      if (!managed.has(found.key)) managed.set(found.key, addon);
      continue;
    }
    rest.push(addon);
  }

  const ordered = order.map((key) => managed.get(key)).filter(Boolean);
  // Addon do site fora do plano (ex.: +18 instalado a mao) entra logo depois.
  for (const [key, addon] of managed) {
    if (!order.includes(key)) ordered.push(addon);
  }

  // So mantem o addon de renovacao quando o vencimento esta perto/ja venceu.
  // Conta ativa no prazo nao mostra o card de renovacao.
  const keepRenewal = renewal.length > 0 && renewalGoesTop(email);
  const renewalItems = keepRenewal ? renewal : [];

  const next = keepRenewal
    ? [...renewalItems, ...ordered, ...rest]
    : [...ordered, ...rest, ...renewalItems];
  const reordered = next.length !== addons.length || next.some((a, i) => a !== addons[i]);
  return { addons: reordered ? next : addons, reordered };
}

/**
 * Tira da conta os addons que o cliente acabou de desmarcar.
 *
 * Sem isso, desmarcar "TV ao vivo" e instalar de novo so adicionava o que
 * estava marcado: a TV continuava instalada ate a proxima rodada do reapply.
 */
export async function removeDisabledAddons(authKey, email, prefs) {
  const disabled = new Set(disabledAddonKeys(prefs));
  if (disabled.size === 0) return { removed: [] };

  const collection = await getAddonCollection(authKey);
  const defs = managedDefs(email);
  const removed = [];

  const next = collection.addons.filter((addon) => {
    const url = addon?.transportUrl || addon?.url || '';
    const managed = managedFor(url, defs);
    if (!managed || !disabled.has(managed.key)) return true;
    removed.push({
      key: managed.key,
      // O nome do catalogo ("TV ao vivo", "+18") diz mais ao cliente do que o nome do manifest.
      title:
        addonCatalog[managed.key]?.title ||
        addon?.manifest?.name ||
        managed.key
    });
    return false;
  });

  if (removed.length > 0) await setAddonCollection(authKey, next);
  return { removed };
}

/** Aplica a ordem numa conta que ja existe (usado logo depois de instalar). */
export async function reorderAccountAddons(authKey, email, planId) {
  const collection = await getAddonCollection(authKey);
  const result = orderCollection(collection.addons, email, planId);
  if (!result.reordered) return { reordered: false };
  await setAddonCollection(authKey, result.addons);
  return { reordered: true };
}

export async function planCollection(collection, email = '', planId = '', prefs = null) {
  const defs = managedDefs(email);
  const configs = prefs ? configsFromPreferences(prefs) : {};
  const disabled = new Set(prefs ? disabledAddonKeys(prefs) : []);
  const seen = new Set();
  const seenKeys = new Set();
  const next = [];
  const swaps = [];
  const removed = [];
  const added = [];
  const pending = [];

  for (const addon of collection) {
    const reason = removalReason(addon);
    if (reason) {
      removed.push({ key: reason, title: removalLabel(addon, reason) });
      continue;
    }

    const url = addon?.transportUrl || addon?.url || '';
    const managed = managedFor(url, defs);
    if (managed && disabled.has(managed.key)) {
      removed.push({
        key: managed.key,
        title: addon?.manifest?.name || addonCatalog[managed.key]?.title || managed.key
      });
      continue;
    }
    if (managed) {
      seenKeys.add(managed.key);
      const target = targetUrlFor(managed.key, url, email, configs);
      if (url !== target) swaps.push({ key: managed.key, from: url, to: target });
      if (seen.has(target)) continue;
      seen.add(target);
      next.push({ ...addon, transportUrl: target, url: target });
      continue;
    }

    if (seen.has(url)) continue;
    seen.add(url);
    next.push(addon);
  }

  for (const key of planKeysFor(planId, prefs)) {
    if (seenKeys.has(key) || disabled.has(key)) continue;
    const saved = configs && typeof configs[key] === 'object' ? configs[key] : {};
    const def = buildAddon(key, { ...defaultConfigFor(key), ...saved }, { email });
    if (seen.has(def.manifestUrl)) continue;
    try {
      const manifest = await fetchManifest(def.manifestUrl);
      next.push({
        transportUrl: def.manifestUrl,
        transportName: 'http',
        manifest,
        flags: { official: false, protected: false }
      });
      seen.add(def.manifestUrl);
      seenKeys.add(key);
      added.push({ key, title: def.title });
    } catch {
      // Fora do ar agora: tenta de novo na proxima atualizacao.
      pending.push({ key, title: def.title });
    }
  }

  const order = orderCollection(next, email, planId);

  return {
    addons: order.addons,
    // Nomes na ordem em que o Stremio vai listar, so para conferir no painel.
    order: order.addons.map(
      (addon) => addon?.manifest?.name || addon?.transportName || 'sem nome'
    ),
    changed: swaps.length + removed.length + added.length + (order.reordered ? 1 : 0),
    swaps,
    removed,
    added,
    pending,
    reordered: order.reordered
  };
}

/**
 * Reaplica os addons do site nas assinaturas ativas e nos testes em andamento.
 * dryRun: so mostra o que mudaria, sem escrever nada.
 */
export async function reapplyAddonCollection({ dryRun = false, onProgress = null } = {}) {
  const subscriptions = store.listSubscriptions();
  const trials = store.listTrials();

  const accounts = [
    ...subscriptions
      .filter((item) => item.status === 'active' || item.status === 'suspended')
      .map((item) => ({ account: item, isTrial: false })),
    ...trials
      .filter((item) => item.status === 'active' || item.status === 'expired')
      .map((item) => ({ account: item, isTrial: true }))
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
      const expired =
        isTrial
          ? subscription.status === 'expired'
          : subscription.status === 'suspended' || subscription.expires_at <= Date.now();

      // Conta vencida/suspensa: remove o que da play, mantem catalogos e garante aviso de renovacao.
      if (expired) {
        const keep = collection.addons.filter((addon) => {
          const url = String(addon?.transportUrl || addon?.url || '');
          if (url.startsWith(`${config.publicUrl}/addon/renovar/`)) return true;
          if (addon?.manifest?.id === 'com.primeflix.renovacao') return true;
          let host = '';
          let pathname = '';
          try { const u = new URL(url); host = u.host; pathname = u.pathname || ''; } catch { return true; }
          if (host === 'fenixflix.fenixhub.online') return false;
          if (host === 'torrentio.strem.fun') return false;
          try {
            const selfHost = new URL(config.publicUrl).host;
            if (host === selfHost) {
              if (pathname.startsWith('/addon/frost/')) return false;
              if (pathname.startsWith('/addon/adult/')) return false;
              if (pathname.startsWith('/addon/adult2/')) return false;
            }
          } catch {}
          // catalogo de streaming fica
          if (host === '7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club') return true;
          return true; // addons de terceiros: nao mexe
        });
        const removedPlay = collection.addons.length - keep.length;
        const renewalPending = renewalNeedsUpdate(keep, subscription.email);
        if (removedPlay === 0 && !renewalPending) {
          report.unchanged.push({ email: subscription.email, addons: collection.addons.length, expired: true });
          continue;
        }
        if (!dryRun) {
          if (removedPlay > 0) await setAddonCollection(authKey, keep);
          await ensureRenewalAddon(authKey, subscription.email);
        }
        report.updated.push({
          email: subscription.email,
          trial: isTrial,
          expired: true,
          changed: removedPlay + (renewalPending ? 1 : 0),
          removedPlay,
          renewal: true,
          order: (keep || []).map((a) => a?.manifest?.name || a?.transportName || 'sem nome')
        });
        if (onProgress) onProgress(report);
        if (!dryRun) await sleep(1200);
        continue;
      }

      const plan = await planCollection(
        collection.addons,
        subscription.email,
        subscription.plan_id,
        accountPreferences(subscription)
      );
      const renewalPending = renewalNeedsUpdate(collection.addons, subscription.email);
      const hasRenewal = (collection.addons || []).some((a) => {
        const url = a?.transportUrl || a?.url || '';
        return (typeof url === 'string' && url.startsWith(`${config.publicUrl}/addon/renovar/`)) || a?.manifest?.id === 'com.primeflix.renovacao';
      });

      if (!plan.changed && !renewalPending && !hasRenewal) {
        report.unchanged.push({
          email: subscription.email,
          addons: plan.addons.length,
          order: plan.order
        });
        continue;
      }

      if (!dryRun) {
        if (plan.changed) await setAddonCollection(authKey, plan.addons);
        if (renewalPending || hasRenewal) {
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
        added: plan.added,
        pending: plan.pending,
        reordered: plan.reordered,
        renewal: renewalPending,
        order: plan.order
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
