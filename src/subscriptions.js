import crypto from 'node:crypto';
import { encrypt, decrypt } from './crypto.js';
import { findPlan, findLegacyPlan } from './plans.js';
import * as store from './db.js';
import { probeAddons, installAddons } from './installer.js';
import { getAddonCollection, setAddonCollection } from './stremio.js';
import { ensureRenewalAddon } from './renewal.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Soma meses preservando o dia (31/01 + 1 mes vira o ultimo dia de fevereiro). */
export function addMonths(timestamp, months) {
  const date = new Date(Number(timestamp) || Date.now());
  const day = date.getUTCDate();
  const target = new Date(date.getTime());
  target.setUTCDate(1);
  target.setUTCMonth(target.getUTCMonth() + Math.max(1, Number(months) || 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.getTime();
}

export function subscriptionExpiry(plan, from = Date.now()) {
  return addMonths(from, plan?.periodMonths || 1);
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function parseAddonUrls(subscription) {
  if (!subscription?.addons_json) return [];
  try {
    const parsed = JSON.parse(subscription.addons_json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item : item?.url))
      .filter((url) => typeof url === 'string' && url.length > 0);
  } catch {
    return [];
  }
}

function subscriptionAuthKey(subscription) {
  if (!subscription?.auth_key_encrypted) return null;
  try {
    return decrypt(subscription.auth_key_encrypted);
  } catch {
    return null;
  }
}

/** Formato que o painel usa. Nunca expoe a chave de acesso. */
export function publicSubscription(subscription, now = Date.now()) {
  const plan =
    findPlan(subscription.plan_id) || findLegacyPlan(subscription.plan_id);
  const expired = subscription.expires_at <= now;
  const status =
    subscription.status === 'suspended'
      ? 'suspended'
      : expired
        ? 'expired'
        : 'active';
  const daysLeft =
    status === 'active'
      ? Math.max(0, Math.ceil((subscription.expires_at - now) / DAY_MS))
      : 0;

  return {
    id: subscription.id,
    email: subscription.email,
    planId: subscription.plan_id,
    planName: plan?.name || subscription.plan_id,
    priceCents: plan?.priceCents ?? null,
    periodMonths: plan?.periodMonths ?? null,
    status,
    startedAt: subscription.started_at,
    expiresAt: subscription.expires_at,
    daysLeft,
    lastOrderId: subscription.last_order_id,
    lastPaymentAt: subscription.last_payment_at,
    suspendedAt: subscription.suspended_at,
    lastError: subscription.last_error,
    hasAccount: Boolean(subscription.auth_key_encrypted)
  };
}

/**
 * Registra um pagamento aprovado e estende a assinatura.
 * O mesmo pedido so pode estender uma vez (idempotente), porque a instalacao
 * e a confirmacao do painel podem chamar esta funcao para o mesmo pedido.
 */
export function recordPaidSubscription({
  email,
  plan,
  orderId = null,
  paidAt = Date.now()
}) {
  if (!email || !plan) {
    throw new Error('Assinatura sem e-mail ou plano.');
  }

  const existing = store.getSubscriptionByEmail(email);
  if (existing && orderId && existing.last_order_id === orderId) {
    return { subscription: existing, created: false, duplicate: true };
  }

  if (existing) {
    // Renovando antes de vencer: os dias restantes sao somados.
    const base = Math.max(existing.expires_at || 0, paidAt);
    const subscription = store.renewSubscription({
      email,
      planId: plan.id,
      expiresAt: addMonths(base, plan.periodMonths || 1),
      paidAt,
      orderId
    });
    return { subscription, created: false, duplicate: false };
  }

  const subscription = store.createSubscription({
    id: crypto.randomUUID(),
    email,
    planId: plan.id,
    startedAt: paidAt,
    expiresAt: addMonths(paidAt, plan.periodMonths || 1),
    lastOrderId: orderId,
    lastPaymentAt: paidAt
  });
  return { subscription, created: true, duplicate: false };
}

/** Guarda a chave e os addons para poder suspender e reativar a conta. */
export function attachSubscriptionAccount({ email, authKey, addons = [] }) {
  const subscription = store.getSubscriptionByEmail(email);
  if (!subscription) return null;

  const urls = [...new Set(
    (Array.isArray(addons) ? addons : [])
      .map((item) => (typeof item === 'string' ? item : item?.manifestUrl || item?.url))
      .filter((url) => typeof url === 'string' && url.length > 0)
  )];

  return store.attachSubscriptionAccount({
    email,
    authKeyEncrypted: authKey ? encrypt(authKey) : null,
    addonsJson: urls.length ? JSON.stringify(urls) : null
  });
}

/**
 * No vencimento a gente tira so o que DA PLAY (Fenix/conteudo, Torrentio/fontes,
 * TV Frost e +18). Os catalogos (vitrine) ficam: assim a pessoa navega normal,
 * mas ao abrir nao tem fonte de stream e so aparece o aviso de renovacao.
 */
function shouldRemoveOnExpire(url) {
  const raw = String(url || '');
  if (!raw) return false;
  // renovacao nunca sai
  if (raw.startsWith(`${config.publicUrl}/addon/renovar/`)) return false;
  let host = '';
  let pathname = '';
  try {
    const parsed = new URL(raw);
    host = parsed.host;
    pathname = parsed.pathname || '';
  } catch {
    return false;
  }
  if (host === 'fenixflix.fenixhub.online') return true; // conteudo (play)
  if (host === 'torrentio.strem.fun') return true;       // fontes (play)
  try {
    if (host === new URL(config.publicUrl).host) {
      if (pathname.startsWith('/addon/frost/')) return true;  // TV (play)
      if (pathname.startsWith('/addon/adult/')) return true;
      if (pathname.startsWith('/addon/adult2/')) return true;
    }
  } catch {}
  return false;
}

function isRenewalUrl(url) {
  const raw = String(url || '');
  return raw.startsWith(`${config.publicUrl}/addon/renovar/`);
}

/** Remove da conta os addons que dao play. Mantem catalogos + renovacao. */
export async function removeSubscriptionAddons(subscription) {
  const authKey = subscriptionAuthKey(subscription);
  const urls = new Set(parseAddonUrls(subscription));
  if (!authKey || urls.size === 0) {
    return { removed: 0, total: 0, skipped: true };
  }

  const collection = await getAddonCollection(authKey);
  const remaining = collection.addons.filter((addon) => {
    const url = addon?.transportUrl;
    if (isRenewalUrl(url) || addon?.manifest?.id === 'com.primeflix.renovacao') return true;
    // remove se for um addon de play conhecido OU se era um addon nosso instalado
    if (shouldRemoveOnExpire(url)) return false;
    if (urls.has(url) && !isRenewalUrl(url)) {
      // era nosso instalado: remove so se for de play (catalogo nosso nao e play)
      try {
        const host = new URL(String(url)).host;
        if (host === '7a82163c306e-stremio-netflix-catalog-addon.baby-beamup.club') return true;
      } catch {}
      return false;
    }
    return true;
  });
  const removed = collection.addons.length - remaining.length;
  if (removed > 0) {
    await setAddonCollection(authKey, remaining);
  }
  return { removed, total: remaining.length, skipped: false };
}

/** Reinstala os addons guardados depois de uma renovacao. */
export async function restoreSubscriptionAddons(subscription) {
  const authKey = subscriptionAuthKey(subscription);
  const urls = parseAddonUrls(subscription);
  if (!authKey || urls.length === 0) {
    return { ok: true, skipped: true };
  }

  const probed = await probeAddons(
    urls.map((url, index) => ({
      key: `restore-${index}`,
      title: 'Prime Flix',
      tagline: 'Reativacao da assinatura',
      manifestUrl: url
    }))
  );
  const result = await installAddons(authKey, probed);
  return { ok: true, skipped: false, ...result };
}

/**
 * Suspende na hora: remove os addons da conta e marca a assinatura.
 * Sem chave guardada, so marca o status (nao ha o que remover daqui).
 */
export async function suspendSubscription(
  subscription,
  { reason = 'Plano vencido', at = Date.now() } = {}
) {
  if (subscription.status === 'suspended') {
    return { ok: true, already: true };
  }

  try {
    const removal = await removeSubscriptionAddons(subscription);
    // Mantem (ou recoloca) o aviso de renovacao para a home nao ficar vazia.
    try {
      const authKey = subscriptionAuthKey(subscription);
      if (authKey) await ensureRenewalAddon(authKey, subscription.email);
    } catch (error) {
      console.error('[renovacao] addon', subscription.email, error?.message || error);
    }
    // Suspensao normal nao e erro; o motivo fica no historico pelo suspended_at.
    store.markSubscriptionSuspended(subscription.email, null, at);
    return { ok: true, removal, reason };
  } catch (error) {
    // Mantem ativa para o agendador tentar de novo no proximo minuto.
    store.markSubscriptionError(
      subscription.email,
      `Falha ao suspender: ${error?.message || error}`
    );
    return { ok: false, error: error?.message || 'erro ao suspender' };
  }
}

/** Depois de renovar, volta a instalar os addons na conta. */
export async function reactivateSubscription(subscription) {
  const fresh = store.getSubscriptionByEmail(subscription.email);
  if (!fresh || fresh.status !== 'active') {
    return { ok: true, skipped: true };
  }

  try {
    const result = await restoreSubscriptionAddons(fresh);
    try {
      await ensureRenewalAddon(subscriptionAuthKey(fresh), fresh.email);
    } catch (error) {
      console.error(
        '[renovacao] addon',
        fresh.email,
        error?.message || error
      );
    }
    if (result.failed?.length) {
      store.markSubscriptionError(
        fresh.email,
        `Reativada, mas ${result.failed.length} addon(s) não responderam: ` +
          result.failed.map((item) => item.title || item.key).join(', ')
      );
    }
    return { ok: true, ...result };
  } catch (error) {
    store.markSubscriptionError(
      fresh.email,
      `Falha ao reativar: ${error?.message || error}`
    );
    return { ok: false, error: error?.message || 'erro ao reativar' };
  }
}

/** Roda junto com a limpeza dos testes: venceu, suspende. */
export async function cleanupExpiredSubscriptions(now = Date.now()) {
  const due = store.listSubscriptionsToSuspend(now);
  const results = [];

  for (const subscription of due) {
    try {
      const result = await suspendSubscription(subscription, {
        reason: 'Plano vencido',
        at: now
      });
      results.push({ email: subscription.email, ...result });
    } catch (error) {
      results.push({
        email: subscription.email,
        ok: false,
        error: error?.message || 'erro ao suspender'
      });
    }
  }

  return results;
}

/** Lista para o painel: quem vence primeiro, ativos antes dos suspensos. */
export function adminSubscriptionList(now = Date.now()) {
  const weight = { active: 0, expired: 1, suspended: 2 };
  return store
    .listSubscriptions()
    .map((subscription) => publicSubscription(subscription, now))
    .sort(
      (a, b) =>
        (weight[a.status] ?? 9) - (weight[b.status] ?? 9) ||
        a.expiresAt - b.expiresAt
    );
}

export function subscriptionForEmail(email) {
  const subscription = store.getSubscriptionByEmail(normalizeEmail(email));
  return subscription ? publicSubscription(subscription) : null;
}
