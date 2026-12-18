import crypto from 'node:crypto';
import { config } from './config.js';
import { findPlan, findLegacyPlan } from './plans.js';
import {
  getAddonCollection,
  setAddonCollection
} from './stremio.js';
import * as store from './db.js';
import { demoTrialState } from './trials.js';

const ADDON_ID = 'com.primeflix.renovacao';
const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_NOTICE_MS = 24 * 60 * 60 * 1000;
const POSTER = `${config.publicUrl}/assets/logo-mark.svg`;
const BACKGROUND = `${config.publicUrl}/assets/hero/background.webp`;
const CATALOG_ID = 'primeflix-renovacao';

function base64url(value) {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function signature(email) {
  return crypto
    .createHmac('sha256', config.secret)
    .update(`renovacao:${String(email).trim().toLowerCase()}`)
    .digest('base64url')
    .slice(0, 24);
}

/** Token opaco por assinante. Nao muda entre teste e assinatura. */
export function renewalToken(email) {
  return `${base64url(String(email).trim().toLowerCase())}.${signature(email)}`;
}

export function renewalEmailFromToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, received] = token.split('.');
  let email;
  try {
    email = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  if (!email || !email.includes('@')) return null;
  const expected = signature(email);
  if (
    received.length !== expected.length ||
    !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))
  ) {
    return null;
  }
  return email;
}

export function renewalAddonUrl(email) {
  return `${config.publicUrl}/addon/renovar/${renewalToken(email)}/manifest.json`;
}

function renewalMeta(account) {
  const vencido =
    account.status === 'expired' ||
    account.status === 'trial_expired' ||
    account.status === 'suspended' ||
    account.status === 'deleted';
  const nome = vencido ? 'Renovar assinatura' : 'Renovar Prime Flix';
  const descricao = vencido
    ? 'Seu acesso ao Prime Flix terminou. Abra para renovar e voltar a assistir.'
    : 'Seu acesso esta perto do fim. Abra para renovar e nao perder o acesso.';
  return {
    id: 'primeflix:renovar',
    type: 'movie',
    name: nome,
    poster: POSTER,
    background: BACKGROUND,
    logo: POSTER,
    description: descricao,
    posterShape: 'square',
    genres: ['Prime Flix']
  };
}

export function renewalManifest() {
  return {
    id: ADDON_ID,
    version: '2.0.0',
    name: 'Prime Flix - Renovacao',
    description: 'Avisos e renovacao da sua assinatura Prime Flix.',
    logo: `${config.publicUrl}/assets/favicon.svg`,
    resources: ['catalog', 'meta', 'stream'],
    types: ['movie', 'series'],
    catalogs: [{ type: 'movie', id: CATALOG_ID, name: 'Renovar Prime Flix' }],
    behaviorHints: { adult: false, configurable: false, configurationRequired: false }
  };
}

function isRenewalAddon(addon) {
  return (
    addon?.manifest?.id === ADDON_ID ||
    (typeof addon?.transportUrl === 'string' &&
      addon.transportUrl.startsWith(`${config.publicUrl}/addon/renovar/`))
  );
}

/** Quanto antes do vencimento o aviso de renovacao sobe para o topo. */
export const RENEWAL_TOP_DAYS = 7;

/**
 * O aviso so fica em primeiro quando o plano esta perto de vencer (ou ja
 * esta suspenso). Fora disso ele vai para o fim: o cliente quer ver o
 * conteudo primeiro.
 */
export function renewalShouldLead(email, now = Date.now()) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return false;

  const assinatura = store.getSubscriptionByEmail(key);
  if (assinatura) {
    if (assinatura.status === 'suspended' || assinatura.status === 'expired') return true;
    const vencimento = assinatura.expires_at || 0;
    if (!vencimento) return true;
    return vencimento - now <= RENEWAL_TOP_DAYS * DAY_MS;
  }

  const teste = store.getTrialByEmail(key);
  if (teste) {
    if (teste.status === 'expired' || teste.status === 'deleted') return true;
    if (teste.status === 'converted') return false;
    const demo = teste.status === 'active' ? demoTrialState(teste) : null;
    if (demo?.state === 'expired' || demo?.state === 'expiring') return true;
    // teste ativo dentro do prazo: nao sobe aviso (cliente ainda esta no periodo gratis)
    return false;
  }

  return false;
}

/** O aviso precisa existir, apontar para o endereco atual e ter o nome novo. */
export function renewalNeedsUpdate(addons, email) {
  if (!Array.isArray(addons)) return false;
  const url = renewalAddonUrl(email);
  const existing = addons.find(isRenewalAddon);
  if (!existing) return true;
  return (
    existing.transportUrl !== url ||
    existing?.manifest?.name !== renewalManifest().name
  );
}

/**
 * Garante o addon de renovacao na conta. Ele nunca entra na lista de addons
 * removidos na suspensao: e o caminho de volta para o cliente.
 */
export async function ensureRenewalAddon(authKey, email) {
  if (!config.renewal.enabled || !authKey || !email) {
    return { added: false, skipped: true };
  }

  const url = renewalAddonUrl(email);
  const collection = await getAddonCollection(authKey);
  const existing = collection.addons.find(isRenewalAddon);
  const rest = collection.addons.filter((addon) => !isRenewalAddon(addon));

  // Conta ativa e longe do vencimento: nao mostra o card de renovacao na home.
  if (!renewalShouldLead(email)) {
    if (existing) {
      await setAddonCollection(authKey, rest);
      return { added: false, removed: true, skipped: false };
    }
    return { added: false, skipped: false };
  }

  if (!renewalNeedsUpdate(collection.addons, email)) {
    return { added: false, skipped: false };
  }

  // O Stremio lista as fontes na ordem dos addons da conta. O aviso so vai
  // para o topo quando o plano esta para vencer; senao fica no fim.
  const aviso = {
    transportUrl: url,
    transportName: 'http',
    manifest: renewalManifest(),
    flags: { official: false, protected: false }
  };
  const addons = renewalShouldLead(email) ? [aviso, ...rest] : [...rest, aviso];
  await setAddonCollection(authKey, addons);
  return { added: true, skipped: false, replaced: Boolean(existing) };
}

function renewalLink(email) {
  return `${config.publicUrl}/renovar/${renewalToken(email)}`;
}

function streamEntry(name, title, description, email) {
  return {
    name,
    title,
    description,
    externalUrl: renewalLink(email),
    behaviorHints: { notWebReady: true }
  };
}

function renewalVisible(account, now = Date.now()) {
  if (!account) return false;
  if (account.status === 'expired' || account.status === 'trial_expired' || account.status === 'suspended' || account.status === 'deleted') return true;
  if (account.kind === 'subscription') {
    return typeof account.daysLeft === 'number' && account.daysLeft <= RENEWAL_TOP_DAYS;
  }
  // teste ativo no prazo: sem card de renovacao (so aparece depois que vencer)
  if (account.kind === 'trial') return false;
  return false;
}

/**
 * Card que aparece na home do Stremio (catalogo proprio do addon).
 * Assim, mesmo sem outros addons, o cliente ve onde renovar.
 */
export function renewalCatalog(email, now = Date.now()) {
  if (!config.renewal.enabled) return { metas: [] };
  const account = renewalAccount(email, now);
  if (!renewalVisible(account, now)) return { metas: [] };
  return { metas: [renewalMeta(account)] };
}

export function renewalMetaResponse(email, now = Date.now()) {
  if (!config.renewal.enabled) return { meta: null };
  const account = renewalAccount(email, now);
  const meta = renewalMeta(account);
  return {
    meta: {
      ...meta,
      links: [{ name: 'Renovar agora', category: 'Prime Flix', url: renewalLink(email) }],
      behaviorHints: { defaultVideoId: 'primeflix:renovar', hasScheduledVideos: false }
    }
  };
}

/**
 * O que aparece quando o cliente abre um titulo.
 * - Vencido/suspenso: mostra so a opcao de renovar (e como os addons de play
 *   foram removidos, vira a unica opcao).
 * - Ativo: nao polui a lista de fontes (os addons de play normais aparecem).
 */
export function renewalStreams(email, now = Date.now()) {
  if (!config.renewal.enabled) return { streams: [] };

  const subscription = store.getSubscriptionByEmail(email);
  if (subscription) {
    if (subscription.status === 'suspended' || subscription.status === 'expired' || subscription.expires_at <= now) {
      return {
        streams: [streamEntry('Prime Flix', 'Seu acesso venceu. Toque para renovar e voltar a assistir.', 'Renovacao da assinatura Prime Flix', email)]
      };
    }

    const daysLeft = Math.ceil((subscription.expires_at - now) / DAY_MS);
    if (daysLeft > config.renewal.days) return { streams: [] };

    const when =
      daysLeft <= 0
        ? 'vence hoje'
        : daysLeft === 1
          ? 'vence amanha'
          : `vence em ${daysLeft} dias`;
    return {
      streams: [streamEntry('Prime Flix', `Seu plano ${when}. Toque para renovar.`, 'Renovacao da assinatura Prime Flix', email)]
    };
  }

  const trial = store.getTrialByEmail(email);
  if (!trial) return { streams: [] };
  if (trial.status === 'deleted') return { streams: [] };

  // Modo conferencia do vencimento: antecipa o aviso sem alterar a data real.
  const demo = trial.status === 'active' ? demoTrialState(trial) : null;
  const remaining =
    demo?.state === 'expiring' ? 2 * 60 * 60 * 1000 : trial.expires_at - now;
  if (demo?.state === 'expired' || trial.status === 'expired' || remaining <= 0) {
    return {
      streams: [streamEntry('Prime Flix', 'Seu teste terminou. Toque para assinar e voltar a assistir.', 'Assinatura Prime Flix', email)]
    };
  }

  if (remaining > TRIAL_NOTICE_MS) return { streams: [] };

  const hours = Math.max(1, Math.ceil(remaining / (60 * 60 * 1000)));
  return {
    streams: [streamEntry('Prime Flix', `Seu teste termina em ${hours}h. Toque para assinar.`, 'Assinatura Prime Flix', email)]
  };
}

/* ---------- area de renovacao ---------- */

export function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, Math.min(6, local.length - 2)))}@${domain}`;
}

/**
 * Quem esta por tras do link: assinante, teste ou conta ja encerrada.
 * Nunca expoe o e-mail completo na tela.
 */
export function renewalAccount(email, now = Date.now()) {
  const subscription = store.getSubscriptionByEmail(email);
  if (subscription) {
    const plan =
      findPlan(subscription.plan_id) || findLegacyPlan(subscription.plan_id);
    const daysLeft = Math.ceil((subscription.expires_at - now) / DAY_MS);
    const expired =
      subscription.status !== 'active' || subscription.expires_at <= now;
    return {
      kind: 'subscription',
      emailMasked: maskEmail(subscription.email),
      planId: subscription.plan_id,
      planName: plan?.name || subscription.plan_id,
      priceCents: plan?.priceCents ?? null,
      status: expired
        ? 'expired'
        : daysLeft <= config.renewal.days
          ? 'expiring'
          : 'active',
      expiresAt: subscription.expires_at,
      daysLeft,
      isTrial: false
    };
  }

  const trial = store.getTrialByEmail(email);
  if (trial && trial.status === 'deleted') {
    return {
      kind: 'deleted',
      emailMasked: maskEmail(trial.email),
      status: 'deleted',
      isTrial: true
    };
  }
  if (trial) {
    const plan = findPlan(trial.plan_id) || findLegacyPlan(trial.plan_id);
    const demo = trial.status === 'active' ? demoTrialState(trial) : null;
    const expired =
      demo?.state === 'expired' || trial.status === 'expired' || trial.expires_at <= now;
    const expiresAt =
      demo?.state === 'expired'
        ? (demo.stageAt || now) - 30 * 60 * 1000
        : demo
          ? now + 2 * 60 * 60 * 1000
          : trial.expires_at;
    return {
      kind: 'trial',
      emailMasked: maskEmail(trial.email),
      planId: trial.plan_id,
      planName: plan?.name || trial.plan_id,
      priceCents: plan?.priceCents ?? null,
      status: expired ? 'trial_expired' : 'trial',
      expiresAt,
      hoursLeft: Math.max(0, Math.ceil((expiresAt - now) / (60 * 60 * 1000))),
      isTrial: true
    };
  }

  return {
    kind: 'unknown',
    emailMasked: maskEmail(email),
    status: 'unknown',
    isTrial: false
  };
}
