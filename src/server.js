import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config, isHttps } from './config.js';
import { encrypt, decrypt } from './crypto.js';
import {
  register,
  login,
  getAddonCollection,
  StremioError
} from './stremio.js';
import { publicPlans, findPlan, findLegacyPlan } from './plans.js';
import {
  addonCatalog,
  buildAddon,
  defaultConfigFor,
  publicAddonSchema,
  sanitizeConfig,
  sanitizeConfigs,
  preferenceSchema,
  normalizePreferences,
  sanitizePreferences,
  configsFromPreferences,
  disabledAddonKeys
} from './catalog.js';
import { probeAddons, installAddons } from './installer.js';
import {
  paymentMode,
  createCheckout,
  createPixForOrder,
  createCardForOrder,
  isOrderPaid,
  consumeOrder,
  syncMercadoPagoPayment,
  syncAuthorizedPayment,
  syncPreapproval,
  cancelSubscriptionForEmail,
  verifyMercadoPagoSignature,
  orderSummary
} from './payments.js';
import {
  createTrialAccount,
  cleanupExpiredTrials,
  deleteTrialNow,
  suspendTrial,
  publicTrial,
  trialConfig,
  trialPassword,
  TrialError
} from './trials.js';
import {
  recordPaidSubscription,
  attachSubscriptionAccount,
  suspendSubscription,
  reactivateSubscription,
  cleanupExpiredSubscriptions,
  adminSubscriptionList,
  publicSubscription
} from './subscriptions.js';
import {
  checkAddonHealth,
  addonHealthReport,
  startAddonHealthMonitor
} from './health.js';
import {
  reapplyAddonCollection,
  addonSignature,
  reorderAccountAddons,
  removeDisabledAddons
} from './reapply.js';
import {
  adminAuthEnabled,
  buildSessionCookie,
  checkCredentials,
  clearFailures,
  clearSessionCookie,
  currentUser,
  hasValidSession,
  isBlocked,
  needsSetup,
  registerFailure,
  setCredentials
} from './adminAuth.js';
import {
  ensureRenewalAddon,
  renewalEmailFromToken,
  renewalManifest,
  renewalStreams,
  renewalCatalog,
  renewalMetaResponse,
  renewalAccount
} from './renewal.js';
import {
  frostEmailFromToken,
  frostManifest,
  frostRelay,
  frostStatus,
  normalizeFrostLang,
  saveFrostMasterUrl
} from './frost.js';
import { adultManifest, adultRelay } from './adult.js';
import { adult2Manifest, adult2Relay } from './adult2.js';
import * as store from './db.js';

const PUBLIC_DIR = path.join(config.root, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'content-security-policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function readJson(req, limit = 20_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error('Pedido muito grande.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('JSON inválido.');
    error.status = 400;
    throw error;
  }
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[name] = part.slice(index + 1).trim();
    }
  }
  return out;
}

function buildCookie(value, maxAgeSeconds) {
  const parts = [
    `sid=${encodeURIComponent(value)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

function sessionCookie(session, maxAgeSeconds) {
  const payload = JSON.stringify({
    authKey: session.authKey,
    email: session.email,
    exp: Date.now() + maxAgeSeconds * 1000
  });
  return buildCookie(encrypt(payload), maxAgeSeconds);
}

function readSession(req) {
  const raw = parseCookies(req).sid;
  if (!raw) return null;
  try {
    const data = JSON.parse(decrypt(raw));
    if (!data?.authKey || !data?.exp || data.exp < Date.now()) return null;
    return { authKey: data.authKey, email: data.email || '' };
  } catch {
    return null;
  }
}

const buckets = new Map();

function allowRequest(key, limit, windowMs) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'desconhecido';
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const received = new URL(origin);
    const expected = new URL(config.publicUrl);
    if (received.host === expected.host) return true;
    return received.host === req.headers.host;
  } catch {
    return false;
  }
}

function requireAdmin(req) {
  const token = req.headers['x-admin-token'];
  if (!config.adminToken || typeof token !== 'string') return false;
  const received = Buffer.from(token);
  const expected = Buffer.from(config.adminToken);
  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
}

function adminIp(req) {
  const forwarded = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'desconhecido';
}

async function serveStatic(req, res, relativePath) {
  const target = path.resolve(PUBLIC_DIR, '.' + path.posix.normalize('/' + relativePath));
  if (!target.startsWith(PUBLIC_DIR)) {
    return sendJson(res, 403, { error: 'Acesso negado.' });
  }

  let stat;
  try {
    stat = await fs.promises.stat(target);
  } catch {
    return sendJson(res, 404, { error: 'Não encontrado.' });
  }
  if (!stat.isFile()) return sendJson(res, 404, { error: 'Não encontrado.' });

  const ext = path.extname(target).toLowerCase();
  const revalidate = ext === '.html' || ext === '.js' || ext === '.css';
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': revalidate ? 'no-cache' : 'public, max-age=86400',
    'content-length': stat.size
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(target).pipe(res);
}

function cleanEmail(value) {
  return typeof value === 'string' ? value.trim().slice(0, 200) : '';
}

function cleanPassword(value) {
  return typeof value === 'string' ? value.slice(0, 200) : '';
}

function planAddons(plan) {
  return plan.addons.filter((key) => Boolean(addonCatalog[key]));
}

function buildDefs(plan, prefs, email = '') {
  const preferences = normalizePreferences(prefs);
  const configs = configsFromPreferences(preferences);
  const disabled = new Set(disabledAddonKeys(preferences));
  return planAddons(plan)
    .filter((key) => !disabled.has(key))
    .map((key) => buildAddon(key, configs[key] ?? defaultConfigFor(key), { email }));
}

/** So o que o navegador precisa: chave generica, rotulo, status e dica. */
function publicProbe(probed) {
  return probed.map(({ key, title, tagline, ok }) => ({
    key,
    title,
    tagline,
    ok
  }));
}

/**
 * Cria/extende a assinatura a partir de um pedido pago.
 * Sempre idempotente pelo ID do pedido.
 */
async function recordOrderSubscription(order, fallbackEmail = null) {
  const email = order?.email || fallbackEmail;
  if (!order || order.status !== 'paid' || !email) return null;
  const plan = findPlan(order.plan_id) || findLegacyPlan(order.plan_id);
  if (!plan) return null;
  try {
    const subscription = recordPaidSubscription({
      email,
      plan,
      orderId: order.id,
      paidAt: order.paid_at || Date.now()
    }).subscription;
    await attachTrialAccount(subscription, plan);
    return subscription;
  } catch (error) {
    console.error('[assinatura] pedido', order.id, error?.message || error);
    return null;
  }
}

/** Hosts dos addons que o site instala, para separar do que ja vem na Stremio. */
function planAddonHosts(plan, email = '') {
  const hosts = new Set();
  for (const key of plan.addons) {
    if (!addonCatalog[key]) continue;
    try {
      hosts.add(new URL(buildAddon(key, defaultConfigFor(key), { email }).manifestUrl).host);
    } catch {
      /* ignora addon invalido */
    }
  }
  return hosts;
}

/**
 * Quando um teste vira assinatura, a conta do teste ja tem os addons aplicados.
 * Guarda a chave e as URLs para poder suspender e reativar depois.
 */
async function attachTrialAccount(subscription, plan) {
  if (!subscription) return null;
  const current = store.getSubscriptionByEmail(subscription.email);
  if (!current || current.auth_key_encrypted) return null;

  const trial = store.getTrialByEmail(subscription.email);
  if (!trial?.auth_key_encrypted) return null;

  try {
    const authKey = decrypt(trial.auth_key_encrypted);
    const collection = await getAddonCollection(authKey);
    const hosts = planAddonHosts(plan, subscription.email);
    const urls = collection.addons
      .map((addon) => addon?.transportUrl)
      .filter((url) => {
        if (typeof url !== 'string') return false;
        // O addon de renovacao fica sempre: e o caminho de volta do cliente.
        if (url.startsWith(`${config.publicUrl}/addon/renovar/`)) return false;
        try {
          return hosts.has(new URL(url).host);
        } catch {
          return false;
        }
      });
    return attachSubscriptionAccount({
      email: subscription.email,
      authKey,
      addons: urls
    });
  } catch (error) {
    console.error(
      '[assinatura] anexar conta do teste',
      subscription.email,
      error?.message || error
    );
    return null;
  }
}

/** Liga um pedido pago a conta criada/entrada depois do checkout. */
async function linkOrderToAccount(orderId, email) {
  if (!orderId || !email) return null;
  const order = store.getOrder(orderId);
  if (!order) return null;
  if (!order.email) store.setOrderEmail(order.id, email);
  return recordOrderSubscription(store.getOrder(order.id));
}

/* ---------- handlers ---------- */

async function handleCreateOrder(req, res, body) {
  const plan = findPlan(typeof body.planId === 'string' ? body.planId : '');
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const session = readSession(req);
  const checkout = await createCheckout(plan, session?.email || null);
  return sendJson(res, 201, { checkout });
}

function handleOrderStatus(res, orderId) {
  const order = orderSummary(orderId);
  if (!order) return sendJson(res, 404, { error: 'Pedido não encontrado.' });
  return sendJson(res, 200, { order });
}

/** Gera o Pix (QR + copia e cola) de um pedido. */
async function handleCreatePix(req, res, orderId, body) {
  const ip = clientIp(req);
  if (!allowRequest(`pix:${ip}`, 20, 10 * 60 * 1000)) {
    return sendJson(res, 429, { error: 'Muitos Pix seguidos. Aguarde um pouco.' });
  }

  const cpf = String(body?.cpf || '').replace(/\D/g, '');
  try {
    const resultado = await createPixForOrder(orderId, {
      cpf: cpf.length === 11 ? cpf : null
    });
    return sendJson(res, 200, { order: orderSummary(orderId), ...resultado });
  } catch (error) {
    const status =
      error.code === 'order_not_found' ? 404 :
      error.code === 'order_paid' ? 409 :
      error.code === 'email_required' ? 400 : 502;
    return sendJson(res, status, { error: error.message, code: error.code || 'pix_failed' });
  }
}

/** Cria a assinatura no cartão e devolve o link do Mercado Pago. */
async function handleCreateCard(req, res, orderId) {
  try {
    const resultado = await createCardForOrder(orderId);
    return sendJson(res, 200, { order: orderSummary(orderId), ...resultado });
  } catch (error) {
    const status =
      error.code === 'order_not_found' ? 404 :
      error.code === 'order_paid' ? 409 :
      error.code === 'email_required' ? 400 : 502;
    return sendJson(res, status, { error: error.message, code: error.code || 'card_failed' });
  }
}

/** Cobrança recorrente aprovada: vira um pedido pago e estende a assinatura. */
async function handleRecurringCharge(authorizedId) {
  const info = await syncAuthorizedPayment(authorizedId);
  if (info.status !== 'approved') return null;

  const orderId = `mp-${authorizedId}`;
  if (!store.getOrder(orderId)) {
    store.createOrder({
      id: orderId,
      planId: info.planId,
      amountCents: info.amountCents || 0,
      status: 'pending',
      provider: 'mercadopago',
      email: info.email
    });
    store.markOrderPaid(orderId, info.paymentId || authorizedId);
  }

  const subscription = await recordOrderSubscription(store.getOrder(orderId));
  if (subscription) {
    if (info.email && info.preapprovalId) {
      store.setSubscriptionPreapproval(info.email, {
        preapprovalId: info.preapprovalId,
        status: 'authorized',
        autoRenew: true
      });
    }
    await reactivateSubscription(subscription);
  }
  return subscription;
}

async function handleRegister(req, res, body) {
  const ip = clientIp(req);
  if (!allowRequest(`register:${ip}`, 8, 10 * 60 * 1000)) {
    return sendJson(res, 429, {
      error: 'Muitas contas criadas deste acesso. Aguarde alguns minutos.'
    });
  }

  const plan = findPlan(typeof body.planId === 'string' ? body.planId : '');
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password);
  const terms = body.terms === true;
  const privacy = body.privacy === true;

  if (!email || !email.includes('@') || email.length < 5) {
    return sendJson(res, 400, { error: 'Informe um e-mail válido.', code: 'invalid_email' });
  }
  if (password.length < 6) {
    return sendJson(res, 400, {
      error: 'A senha precisa ter pelo menos 6 caracteres.',
      code: 'weak_password'
    });
  }
  if (!terms || !privacy) {
    return sendJson(res, 400, {
      error: 'Para criar a conta, aceite os termos e a política de privacidade.',
      code: 'terms_required'
    });
  }

  const { authKey, user } = await register({
    email,
    password,
    marketing: body.marketing === true
  });

  if (typeof body.orderId === 'string') {
    await linkOrderToAccount(body.orderId, user.email || email);
  }

  const maxAge = config.sessionMinutes * 60;
  const trial = store.getTrialByEmail(user.email || email);

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'set-cookie': sessionCookie({ authKey, email: user.email || email }, maxAge)
  });
  res.end(JSON.stringify({
    connected: true,
    user: { email: user.email || email },
    plan: { id: plan.id, name: plan.name },
    trial: publicTrial(trial)
  }));
}

async function handleLogin(req, res, body) {
  const ip = clientIp(req);
  if (!allowRequest(`login:${ip}`, 12, 10 * 60 * 1000)) {
    return sendJson(res, 429, {
      error: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
    });
  }

  const plan = findPlan(typeof body.planId === 'string' ? body.planId : '');
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password);
  if (!email || !password) {
    return sendJson(res, 400, { error: 'Informe e-mail e senha.' });
  }

  const { authKey, user } = await login(email, password);

  if (typeof body.orderId === 'string') {
    await linkOrderToAccount(body.orderId, user.email || email);
  }

  const maxAge = config.sessionMinutes * 60;
  const trial = store.getTrialByEmail(user.email || email);

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'set-cookie': sessionCookie({ authKey, email: user.email || email }, maxAge)
  });
  res.end(JSON.stringify({
    connected: true,
    user: { email: user.email || email },
    plan: { id: plan.id, name: plan.name },
    trial: publicTrial(trial)
  }));
}

async function handleCreateTrial(req, res, body) {
  const info = trialConfig();
  if (!info.enabled) {
    return sendJson(res, 403, { error: 'O teste grátis está desativado.' });
  }

  const ip = clientIp(req);
  if (!allowRequest(`trial:${ip}`, 5, 60 * 60 * 1000)) {
    return sendJson(res, 429, {
      error: 'Muitos testes criados deste acesso. Aguarde um pouco.'
    });
  }

  const email = cleanEmail(body.email);
  if (!email || !email.includes('@') || email.length < 5) {
    return sendJson(res, 400, {
      error: 'Informe um e-mail válido.',
      code: 'invalid_email'
    });
  }
  if (body.terms !== true) {
    return sendJson(res, 400, {
      error: 'Para começar o teste, aceite os termos e a política de privacidade.',
      code: 'terms_required'
    });
  }

  const { trial, authKey, password, user } = await createTrialAccount({
    email,
    marketing: body.marketing === true
  });

  const maxAge = config.sessionMinutes * 60;
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'set-cookie': sessionCookie(
      { authKey, email: user.email || email },
      maxAge
    )
  });
  res.end(JSON.stringify({
    connected: true,
    user: { email: user.email || email },
    trial: publicTrial(trial),
    password
  }));
}

function handleTrialInfo(req, res) {
  const info = trialConfig();
  const plan = findPlan(info.planId);
  return sendJson(res, 200, {
    enabled: info.enabled,
    minutes: info.minutes,
    label: info.label,
    plan: plan
      ? { id: plan.id, name: plan.name, price: plan.priceCents }
      : null
  });
}

function handleSession(req, res) {
  const session = readSession(req);
  if (!session) return sendJson(res, 200, { connected: false });
  const trial = store.getTrialByEmail(session.email);
  const subscription = store.getSubscriptionByEmail(session.email);
  return sendJson(res, 200, {
    connected: true,
    user: { email: session.email },
    trial: publicTrial(trial),
    preferences: savedConfigs(trial, subscription)
  });
}

/** Escolhas ja salvas, para o configurador abrir como a pessoa deixou. */
function savedConfigs(...rows) {
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row?.configs_json || 'null');
      if (parsed && typeof parsed === 'object') return normalizePreferences(parsed);
    } catch {
      /* coluna vazia ou corrompida: tenta a proxima */
    }
  }
  return null;
}

function handleDisconnect(req, res) {
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'set-cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
  });
  res.end(JSON.stringify({ connected: false }));
}

async function handlePreview(req, res, body) {
  const plan = findPlan(typeof body.planId === 'string' ? body.planId : '');
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const defs = buildDefs(plan, body.prefs ?? body.configs, body.email || 'preview@primeflix.local');
  const probed = await probeAddons(defs);
  return sendJson(res, 200, {
    addons: publicProbe(probed),
    allOk: probed.every((item) => item.ok)
  });
}

async function handleInstall(req, res, body) {
  const session = readSession(req);
  if (!session) {
    return sendJson(res, 401, {
      error: 'Sua sessão expirou. Entre na conta de novo para instalar.',
      code: 'session_expired'
    });
  }

  const ip = clientIp(req);
  if (!allowRequest(`install:${ip}`, 20, 10 * 60 * 1000)) {
    return sendJson(res, 429, { error: 'Muitas instalações. Aguarde um pouco.' });
  }

  const plan =
    findPlan(typeof body.planId === 'string' ? body.planId : '') ||
    findLegacyPlan(typeof body.planId === 'string' ? body.planId : '');
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const orderId = typeof body.orderId === 'string' ? body.orderId : '';
  const trial = store.getActiveTrialByEmail(session.email);
  const orderPaid = isOrderPaid(orderId, plan.id);
  const currentSubscription = store.getSubscriptionByEmail(session.email);
  const activeSubscription = Boolean(
    currentSubscription &&
      currentSubscription.status === 'active' &&
      currentSubscription.expires_at > Date.now() &&
      currentSubscription.plan_id === plan.id
  );

  if (!orderPaid && !trial && !activeSubscription) {
    const previous = store.getTrialByEmail(session.email);
    const trialEnded = Boolean(previous && previous.status !== 'converted');
    const subscriptionEnded = Boolean(
      currentSubscription &&
        (currentSubscription.status !== 'active' ||
          currentSubscription.expires_at <= Date.now())
    );
    return sendJson(res, 402, {
      error: subscriptionEnded
        ? 'Sua assinatura venceu. Renove para voltar a assistir em todas as telas.'
        : trialEnded
          ? 'Seu teste grátis terminou. Escolha um plano para continuar.'
          : 'Pagamento pendente para este plano.',
      code: subscriptionEnded
        ? 'subscription_expired'
        : trialEnded
          ? 'trial_expired'
          : 'payment_required'
    });
  }

  const defs = buildDefs(plan, body.prefs ?? body.configs, session.email);
  // Addon fora do ar agora nao trava a instalacao: entra na proxima atualizacao.
  const probed = await probeAddons(defs);

  const result = await installAddons(session.authKey, probed);
  const installedAddons = probed.map((item) => item.manifestUrl);

  // Desmarcou TV, +18 ou mais players? Sai da conta agora, nao so no reapply.
  try {
    const dropped = await removeDisabledAddons(
      session.authKey,
      session.email,
      body.prefs ?? body.configs
    );
    if (dropped.removed.length > 0) {
      result.removed = [...(result.removed || []), ...dropped.removed];
      result.total = Math.max(0, (result.total || 0) - dropped.removed.length);
    }
  } catch (error) {
    console.error('[instalar] remover desmarcados', session.email, error?.message || error);
  }

  // Guarda o que a pessoa escolheu: o reapply nao pode voltar para o padrao.
  store.saveAccountConfigs(
    session.email,
    sanitizePreferences(normalizePreferences(body.prefs ?? body.configs))
  );

  if (orderPaid) {
    await recordOrderSubscription(store.getOrder(orderId), session.email);
  }
  if (orderPaid || activeSubscription) {
    attachSubscriptionAccount({
      email: session.email,
      authKey: session.authKey,
      addons: installedAddons
    });
  }

  if (config.renewal.enabled) {
    try {
      await ensureRenewalAddon(session.authKey, session.email);
    } catch (error) {
      console.error(
        '[renovacao] addon',
        session.email,
        error?.message || error
      );
    }
  }

  try {
    await reorderAccountAddons(session.authKey, session.email, plan.id);
  } catch (error) {
    console.error('[ordem] addons', session.email, error?.message || error);
  }

  consumeOrder(orderId);
  store.logInstall({
    planId: plan.id,
    added: result.added.length,
    skipped: result.skipped.length,
    failed: result.failed.length
  });

  const headers = {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  };
  // No teste, a sessao continua para a pessoa poder ajustar as preferencias.
  if (!trial) {
    headers['set-cookie'] = 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
  }
  res.writeHead(200, headers);
  res.end(JSON.stringify({
    plan: { id: plan.id, name: plan.name },
    account: { email: session.email },
    trial: trial ? publicTrial(trial) : null,
    trialPassword: trial ? trialPassword(trial) : null,
    ...result
  }));
}

async function handleWebhook(req, res) {
  if (config.paymentMode !== 'mercadopago') {
    return sendJson(res, 200, { ok: true });
  }

  const body = await readJson(req, 64_000).catch(() => null);
  if (!body) return sendJson(res, 200, { ok: true });

  const tipo = String(body?.type || body?.topic || '');
  const dataId = body?.data?.id ?? body?.id ?? null;
  if (!dataId) return sendJson(res, 200, { ok: true });

  if (!verifyMercadoPagoSignature(req, String(dataId))) {
    return sendJson(res, 401, { error: 'assinatura invalida' });
  }

  try {
    if (tipo === 'payment') {
      const info = await syncMercadoPagoPayment(String(dataId));
      if (info.status === 'paid' && info.orderId) {
        const pedido = store.getOrder(info.orderId);
        if (pedido) {
          const subscription = await recordOrderSubscription(pedido);
          if (subscription) {
            if (info.preapprovalId) {
              store.setSubscriptionPreapproval(pedido.email, {
                preapprovalId: info.preapprovalId,
                status: 'authorized',
                autoRenew: true
              });
            }
            await reactivateSubscription(subscription);
          }
        }
      }
    } else if (tipo === 'subscription_authorized_payment') {
      await handleRecurringCharge(String(dataId));
    } else if (tipo === 'subscription_preapproval') {
      const info = await syncPreapproval(String(dataId));
      if (info.email) {
        store.setSubscriptionPreapproval(info.email, {
          preapprovalId: info.preapprovalId,
          status: info.status,
          autoRenew: info.status === 'authorized'
        });
      }
    }
  } catch (error) {
    console.error('[webhook]', tipo || 'evento', error?.message || error);
  }

  return sendJson(res, 200, { ok: true });
}

function adminOrderList(limit = 100) {
  return store.listOrders(limit).map((order) => {
    const plan = findPlan(order.plan_id) || findLegacyPlan(order.plan_id);
    return {
      id: order.id,
      planId: order.plan_id,
      planName: plan?.name || order.plan_id,
      amountCents: order.amount_cents,
      status: order.status,
      email: order.email || null,
      provider: order.provider || null,
      createdAt: order.created_at,
      paidAt: order.paid_at,
      usedAt: order.used_at
    };
  });
}

function handleAdminOrders(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  return sendJson(res, 200, { orders: adminOrderList() });
}

function handleAdminBackup(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  store.checkpointDatabase();

  const file = path.join(config.dataDir, 'app.db');
  if (!fs.existsSync(file)) {
    return sendJson(res, 404, { error: 'Banco de dados não encontrado.' });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const stat = fs.statSync(file);
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="primeflix-${stamp}.db"`,
    'content-length': stat.size,
    'cache-control': 'no-store'
  });
  fs.createReadStream(file).pipe(res);
}

async function handleAdminConfirm(req, res, orderId) {  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const order = store.markOrderPaid(orderId, 'manual');
  if (!order) return sendJson(res, 404, { error: 'Pedido não encontrado.' });

  const subscription = await recordOrderSubscription(order);
  const reactivated = subscription
    ? await reactivateSubscription(subscription)
    : null;

  return sendJson(res, 200, {
    order: orderSummary(orderId),
    subscription: subscription
      ? publicSubscription(store.getSubscriptionByEmail(subscription.email))
      : null,
    reactivated
  });
}

function handleAdminSubscriptions(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  return sendJson(res, 200, { subscriptions: adminSubscriptionList() });
}

function handleAdminAddonHealth(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  return sendJson(res, 200, { addons: addonHealthReport() });
}

async function handleAdminAddonHealthCheck(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  await checkAddonHealth();
  return sendJson(res, 200, { addons: addonHealthReport() });
}

function handleAdminFrostStatus(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  return sendJson(res, 200, frostStatus());
}

/** Guarda o link pessoal do FrostStream criptografado no banco. */
async function handleAdminFrostSave(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const body = await readJson(req).catch(() => null);
  try {
    saveFrostMasterUrl(body?.url);
    const manifest = await frostManifest();
    return sendJson(res, 200, {
      ok: true,
      status: frostStatus(),
      name: manifest?.name || null,
      resources: manifest?.resources || []
    });
  } catch (error) {
    return sendJson(res, 400, { error: error?.message || 'Não foi possível salvar.' });
  }
}

async function handleAdminReapply(req, res, { dryRun }) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  try {
    const report = await reapplyAddonCollection({ dryRun });
    if (!dryRun) {
      store.setMeta('reapply_signature', addonSignature());
    }
    return sendJson(res, 200, report);
  } catch (error) {
    return sendJson(res, 500, {
      error: error?.message || 'Não foi possível reaplicar os addons.'
    });
  }
}

/* ---------- addon de renovacao ---------- */

function sendAddonJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

function handleRenewalAddon(req, res, pathname) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...SECURITY_HEADERS,
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'content-type'
    });
    return res.end();
  }
  if (req.method !== 'GET') {
    return sendAddonJson(res, 405, { error: 'Método não permitido.' });
  }

  const rest = pathname.slice('/addon/renovar/'.length);
  const slash = rest.indexOf('/');
  if (slash === -1) return sendAddonJson(res, 404, { error: 'Não encontrado.' });

  const token = decodeURIComponent(rest.slice(0, slash));
  const action = rest.slice(slash + 1);
  const email = renewalEmailFromToken(token);
  if (!email) return sendAddonJson(res, 404, { error: 'Não encontrado.' });

    if (action === 'manifest.json') {
    return sendAddonJson(res, 200, renewalManifest());
  }
  if (/^catalog\/movie\/[^/.]+(\.json)?$/.test(action)) {
    return sendAddonJson(res, 200, renewalCatalog(email));
  }
  if (/^meta\/movie\/[^/.]+(\.json)?$/.test(action)) {
    return sendAddonJson(res, 200, renewalMetaResponse(email));
  }
  if (/^stream\/(movie|series)\/[^/.]+(\.json)?$/.test(action)) {
    return sendAddonJson(res, 200, renewalStreams(email));
  }
  return sendAddonJson(res, 404, { error: 'Nao encontrado.' });
}

/** Addon do FrostStream atras do nosso dominio: o cliente nunca ve o token. */
async function handleFrostAddon(req, res, pathname) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...SECURITY_HEADERS,
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'content-type'
    });
    return res.end();
  }
  if (req.method !== 'GET') {
    return sendAddonJson(res, 405, { error: 'Método não permitido.' });
  }

  const partes = pathname.slice('/addon/frost/'.length).split('/');
  if (partes.length < 3) return sendAddonJson(res, 404, { error: 'Não encontrado.' });

  const token = decodeURIComponent(partes[0] || '');
  const lang = normalizeFrostLang(partes[1]);
  const action = partes.slice(2).join('/');
  const email = frostEmailFromToken(token);
  if (!email) {
    return sendAddonJson(res, 404, { error: 'Não encontrado.' });
  }
  if (!lang) {
    return sendAddonJson(res, 404, { error: 'Não encontrado.' });
  }

  if (action === 'manifest.json') {
    return sendAddonJson(res, 200, await frostManifest());
  }

  const data = await frostRelay(action, lang);
  if (!data) return sendAddonJson(res, 404, { error: 'Não encontrado.' });
  return sendAddonJson(res, 200, data);
}

/** Addon +18 tambem atras do nosso dominio, pelo mesmo motivo do Frost. */
async function handleAdultAddon(req, res, pathname, provider) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...SECURITY_HEADERS,
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': 'content-type'
    });
    return res.end();
  }
  if (req.method !== 'GET') {
    return sendAddonJson(res, 405, { error: 'Método não permitido.' });
  }

  const rest = pathname.slice(provider.prefix.length);
  const slash = rest.indexOf('/');
  if (slash === -1) return sendAddonJson(res, 404, { error: 'Não encontrado.' });

  const token = decodeURIComponent(rest.slice(0, slash));
  const action = rest.slice(slash + 1);
  if (!frostEmailFromToken(token)) {
    return sendAddonJson(res, 404, { error: 'Não encontrado.' });
  }

  if (action === 'manifest.json') {
    return sendAddonJson(res, 200, await provider.manifest());
  }

  const data = await provider.relay(action);
  if (!data) return sendAddonJson(res, 404, { error: 'Não encontrado.' });
  return sendAddonJson(res, 200, data);
}

/* ---------- area de renovacao (link do addon) ---------- */

function renewalPlans() {
  return publicPlans().map((plan) => ({
    id: plan.id,
    name: plan.name,
    priceCents: plan.priceCents,
    price: plan.price,
    periodSuffix: plan.periodSuffix,
    billingNote: plan.billingNote,
    highlight: plan.highlight
  }));
}

function splitRenewalApi(pathname) {
  const rest = pathname.slice('/api/renovar/'.length);
  const index = rest.indexOf('/');
  if (index === -1) {
    return { token: decodeURIComponent(rest), action: '' };
  }
  return {
    token: decodeURIComponent(rest.slice(0, index)),
    action: rest.slice(index + 1)
  };
}

function handleRenewalInfo(req, res, token) {
  const email = renewalEmailFromToken(token);
  if (!email) return sendJson(res, 404, { error: 'Link inválido.' });
  return sendJson(res, 200, {
    account: renewalAccount(email),
    plans: renewalPlans(),
    paymentMode: paymentMode(),
    paymentMethods: paymentMode() === 'mercadopago' ? ['pix', 'card'] : []
  });
}

async function handleRenewalOrder(req, res, token, body) {
  const email = renewalEmailFromToken(token);
  if (!email) return sendJson(res, 404, { error: 'Link inválido.' });

  const ip = clientIp(req);
  if (!allowRequest(`renovar:${ip}`, 10, 10 * 60 * 1000)) {
    return sendJson(res, 429, { error: 'Muitos pedidos. Aguarde um pouco.' });
  }

  const account = renewalAccount(email);
  if (account.kind === 'deleted' || account.kind === 'unknown') {
    return sendJson(res, 410, {
      error: 'Esta conta não existe mais. Crie uma nova conta para assinar.'
    });
  }

  const requestedPlan = typeof body.planId === 'string' ? body.planId : '';
  const plan =
    findPlan(requestedPlan) ||
    (requestedPlan && requestedPlan === account.planId
      ? findLegacyPlan(requestedPlan)
      : null) ||
    findPlan(account.planId) ||
    (account.planId ? findLegacyPlan(account.planId) : null);
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const checkout = await createCheckout(plan, email);
  let reactivated = null;
  if (checkout.mode === 'off') {
    const subscription = await recordOrderSubscription(store.getOrder(checkout.id));
    reactivated = subscription ? await reactivateSubscription(subscription) : null;
  }
  return sendJson(res, 201, {
    checkout,
    order: orderSummary(checkout.id),
    account: renewalAccount(email),
    reactivated
  });
}

function handleRenewalOrderStatus(req, res, token, orderId) {
  const email = renewalEmailFromToken(token);
  if (!email) return sendJson(res, 404, { error: 'Link inválido.' });

  const order = store.getOrder(orderId);
  if (
    !order ||
    String(order.email || '').trim().toLowerCase() !== email.toLowerCase()
  ) {
    return sendJson(res, 404, { error: 'Pedido não encontrado.' });
  }

  return sendJson(res, 200, {
    order: orderSummary(orderId),
    account: renewalAccount(email)
  });
}

async function handleAdminRenewSubscription(req, res, email, body) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const subscription = store.getSubscriptionByEmail(email);
  if (!subscription) {
    return sendJson(res, 404, { error: 'Assinatura não encontrada.' });
  }

  const requestedPlan = typeof body.planId === 'string' ? body.planId : '';
  const plan =
    findPlan(requestedPlan || subscription.plan_id) ||
    (requestedPlan ? null : findLegacyPlan(subscription.plan_id));
  if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });

  const result = recordPaidSubscription({
    email: subscription.email,
    plan,
    orderId: null,
    paidAt: Date.now()
  });
  const reactivated = await reactivateSubscription(result.subscription);

  return sendJson(res, 200, {
    subscription: publicSubscription(
      store.getSubscriptionByEmail(subscription.email)
    ),
    reactivated
  });
}

async function handleAdminSuspendSubscription(req, res, email) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const subscription = store.getSubscriptionByEmail(email);
  if (!subscription) {
    return sendJson(res, 404, { error: 'Assinatura não encontrada.' });
  }

  const result = await suspendSubscription(subscription, {
    reason: 'Suspenso pelo painel'
  });
  if (!result.ok) {
    return sendJson(res, 502, {
      error: 'Não foi possível suspender agora. O site vai tentar de novo.',
      details: result.error
    });
  }

  return sendJson(res, 200, {
    subscription: publicSubscription(
      store.getSubscriptionByEmail(subscription.email)
    ),
    result
  });
}

function handleAdminStats(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const now = Date.now();
  const subscriptions = adminSubscriptionList(now);
  const active = subscriptions.filter((item) => item.status === 'active');

  const trials = store.listTrials();
  const trialsActive = trials.filter(
    (trial) => trial.status === 'active' && trial.expires_at > now
  ).length;
  const trialsConverted = trials.filter(
    (trial) => trial.status === 'converted'
  ).length;

  const orders = store.listOrders(1000);

  return sendJson(res, 200, {
    installs: store.totalInstalls(),
    subscriptions: {
      total: subscriptions.length,
      active: active.length,
      expiring: active.filter((item) => item.daysLeft <= 7).length,
      suspended: subscriptions.filter(
        (item) => item.status === 'suspended' || item.status === 'expired'
      ).length
    },
    trials: {
      total: trials.length,
      active: trialsActive,
      converted: trialsConverted,
      ended: trials.length - trialsActive - trialsConverted
    },
    orders: {
      total: orders.length,
      pending: orders.filter((order) => order.status === 'pending').length,
      paid: orders.filter((order) => order.status === 'paid').length,
      used: orders.filter((order) => order.status === 'used').length
    }
  });
}

function handleAdminTrials(req, res) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const trials = store.listTrials().map((trial) => {
    const info = publicTrial(trial);
    return {
      ...info,
      status: info.active
        ? 'active'
        : trial.status === 'active'
          ? 'expired'
          : trial.status,
      email: trial.email,
      demo: info.demo || null,
      createdAt: trial.created_at,
      convertedAt: trial.converted_at,
      deletedAt: trial.deleted_at,
      lastError: trial.last_error
    };
  });
  return sendJson(res, 200, { trials });
}

/** Liga ou desliga a simulacao de vencimento de um teste (nao apaga a conta). */
async function handleAdminTrialDemo(req, res, id) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const trial = store.getTrialById(id);
  if (!trial) return sendJson(res, 404, { error: 'Teste não encontrado.' });

  const body = (await readJson(req).catch(() => null)) || {};

  if (body.state === 'auto') {
    const minutes = Number(body.minutes);
    const wait = Number.isFinite(minutes) && minutes >= 1 && minutes <= 120 ? Math.floor(minutes) : 5;
    store.setTrialDemoState(
      trial.email_key,
      JSON.stringify({ mode: 'auto', stageAt: Date.now() + wait * 60 * 1000 })
    );
    return sendJson(res, 200, {
      ok: true,
      demo: 'auto',
      minutes: wait,
      trial: publicTrial(store.getTrialById(id))
    });
  }

  const state = ['expiring', 'expired', 'off'].includes(body.state) ? body.state : null;
  if (!state) {
    return sendJson(res, 400, {
      error: 'Estado inválido. Use auto, expiring, expired ou off.'
    });
  }

  store.setTrialDemoState(trial.email_key, state === 'off' ? null : state);
  return sendJson(res, 200, {
    ok: true,
    demo: state === 'off' ? null : state,
    trial: publicTrial(store.getTrialById(id))
  });
}

async function handleAdminSuspendTrial(req, res, id) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token invalido.' });
  const trial = store.getTrialById(id);
  if (!trial) return sendJson(res, 404, { error: 'Teste nao encontrado.' });
  if (trial.status === 'converted') {
    return sendJson(res, 409, { error: 'Este teste ja virou assinatura.' });
  }
  if (trial.status === 'deleted') {
    return sendJson(res, 409, { error: 'Este teste ja foi apagado.' });
  }
  const result = await suspendTrial(trial);
  return sendJson(res, 200, { ok: true, result, trial: publicTrial(store.getTrialById(id)) });
}

async function handleAdminDeleteTrial(req, res, id) {
  if (!requireAdmin(req)) return sendJson(res, 401, { error: 'Token inválido.' });
  const trial = store.getTrialById(id);
  if (!trial) return sendJson(res, 404, { error: 'Teste não encontrado.' });
  if (trial.status === 'deleted') {
    return sendJson(res, 200, { ok: true, alreadyDeleted: true });
  }

  const result = await deleteTrialNow(trial);
  if (!result.ok) {
    return sendJson(res, 502, {
      error: 'Não foi possível encerrar a conta agora.',
      details: result.errors
    });
  }
  return sendJson(res, 200, { ok: true, result });
}

/* ---------- router ---------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true });
    }

    if (pathname.startsWith('/addon/renovar/')) {
      return handleRenewalAddon(req, res, pathname);
    }

    if (pathname.startsWith('/addon/frost/')) {
      return await handleFrostAddon(req, res, pathname);
    }

    if (pathname.startsWith('/addon/adult/')) {
      return await handleAdultAddon(req, res, pathname, {
        prefix: '/addon/adult/',
        manifest: adultManifest,
        relay: adultRelay
      });
    }

    if (pathname.startsWith('/addon/adult2/')) {
      return await handleAdultAddon(req, res, pathname, {
        prefix: '/addon/adult2/',
        manifest: adult2Manifest,
        relay: adult2Relay
      });
    }

    if (req.method === 'POST' && pathname.startsWith('/api/') && pathname !== '/api/webhooks/mercadopago') {
      if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origem inválida.' });
    }

    if (pathname === '/api/plans' && req.method === 'GET') {
      return sendJson(res, 200, { plans: publicPlans() });
    }

    if (pathname === '/api/trial' && req.method === 'GET') {
      return handleTrialInfo(req, res);
    }

    if (pathname === '/api/trials' && req.method === 'POST') {
      return await handleCreateTrial(req, res, await readJson(req));
    }

    if (pathname === '/api/addons' && req.method === 'GET') {
      const plan = findPlan(url.searchParams.get('plano') || '');
      if (!plan) return sendJson(res, 404, { error: 'Plano não encontrado.' });
      const review = paymentMode() === 'off' && url.searchParams.get('revisar') === '1';
      return sendJson(res, 200, {
        paymentMode: paymentMode(),
        paymentMethods: paymentMode() === 'mercadopago' ? ['pix', 'card'] : [],
        plan: { id: plan.id, name: plan.name, price: plan.priceCents },
        review,
        preferences: preferenceSchema(),
        addons: publicAddonSchema(planAddons(plan), { includeHidden: review })
      });
    }

    if (pathname === '/api/orders' && req.method === 'POST') {
      const ip = clientIp(req);
      if (!allowRequest(`order:${ip}`, 20, 10 * 60 * 1000)) {
        return sendJson(res, 429, { error: 'Muitos pedidos. Aguarde um pouco.' });
      }
      return await handleCreateOrder(req, res, await readJson(req));
    }

    if (pathname.startsWith('/api/orders/') && req.method === 'POST') {
      const resto = pathname.slice('/api/orders/'.length);
      if (resto.endsWith('/pix')) {
        const id = decodeURIComponent(resto.slice(0, -'/pix'.length));
        return await handleCreatePix(req, res, id, await readJson(req).catch(() => null));
      }
      if (resto.endsWith('/card')) {
        const id = decodeURIComponent(resto.slice(0, -'/card'.length));
        return await handleCreateCard(req, res, id);
      }
      return sendJson(res, 404, { error: 'Não encontrado.' });
    }

    if (pathname.startsWith('/api/orders/') && req.method === 'GET') {
      return handleOrderStatus(res, pathname.slice('/api/orders/'.length));
    }

    if (pathname.startsWith('/api/renovar/')) {
      const { token, action } = splitRenewalApi(pathname);
      if (action === '' && req.method === 'GET') {
        return handleRenewalInfo(req, res, token);
      }
      if (action === 'order' && req.method === 'POST') {
        return await handleRenewalOrder(req, res, token, await readJson(req));
      }
      if (action.startsWith('order/') && req.method === 'GET') {
        return handleRenewalOrderStatus(
          req,
          res,
          token,
          action.slice('order/'.length)
        );
      }
      return sendJson(res, 404, { error: 'Não encontrado.' });
    }

    if (pathname === '/api/account/register' && req.method === 'POST') {
      return await handleRegister(req, res, await readJson(req));
    }

    if (pathname === '/api/account/login' && req.method === 'POST') {
      return await handleLogin(req, res, await readJson(req));
    }

    if (pathname === '/api/session' && req.method === 'GET') {
      return handleSession(req, res);
    }

    if (pathname === '/api/session/disconnect' && req.method === 'POST') {
      return handleDisconnect(req, res);
    }

    if (pathname === '/api/preview' && req.method === 'POST') {
      return await handlePreview(req, res, await readJson(req));
    }

    if (pathname === '/api/install' && req.method === 'POST') {
      return await handleInstall(req, res, await readJson(req));
    }

    if (pathname === '/api/webhooks/mercadopago' && req.method === 'POST') {
      return await handleWebhook(req, res);
    }

    if (pathname === '/api/admin/orders' && req.method === 'GET') {
      return handleAdminOrders(req, res);
    }

    if (pathname === '/api/admin/backup' && req.method === 'GET') {
      return handleAdminBackup(req, res);
    }

    if (pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/confirm') && req.method === 'POST') {
      const orderId = pathname.slice('/api/admin/orders/'.length, -'/confirm'.length);
      return await handleAdminConfirm(req, res, orderId);
    }

    if (pathname === '/api/admin/subscriptions' && req.method === 'GET') {
      return handleAdminSubscriptions(req, res);
    }

    if (pathname === '/api/admin/session' && req.method === 'GET') {
      return sendJson(res, 200, {
        enabled: adminAuthEnabled(),
        configured: !needsSetup(),
        user: currentUser(),
        authenticated: hasValidSession(req)
      });
    }

    if (pathname === '/api/admin/setup' && req.method === 'POST') {
      if (!needsSetup()) {
        return sendJson(res, 403, { error: 'Login já configurado.' });
      }

      const body = await readJson(req);
      const user = String(body?.user || '').trim();
      const password = String(body?.password || '');

      if (user.length < 3) {
        return sendJson(res, 400, { error: 'O login precisa ter pelo menos 3 caracteres.' });
      }
      if (password.length < 8) {
        return sendJson(res, 400, { error: 'A senha precisa ter pelo menos 8 caracteres.' });
      }

      setCredentials(user, password);
      res.setHeader('set-cookie', buildSessionCookie());
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/reset' && req.method === 'POST') {
      if (!requireAdmin(req)) {
        return sendJson(res, 401, { error: 'Token de admin inválido.' });
      }

      const body = await readJson(req);
      const user = String(body?.user || '').trim();
      const password = String(body?.password || '');

      if (user.length < 3) {
        return sendJson(res, 400, { error: 'O login precisa ter pelo menos 3 caracteres.' });
      }
      if (password.length < 8) {
        return sendJson(res, 400, { error: 'A senha precisa ter pelo menos 8 caracteres.' });
      }

      setCredentials(user, password);
      clearFailures(adminIp(req));
      res.setHeader('set-cookie', buildSessionCookie());
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const ip = adminIp(req);
      const blockedFor = isBlocked(ip);
      if (blockedFor) {
        return sendJson(res, 429, {
          error: `Muitas tentativas. Tente de novo em ${blockedFor} minuto(s).`
        });
      }

      const body = await readJson(req);
      if (!checkCredentials(body?.user, body?.password)) {
        registerFailure(ip);
        return sendJson(res, 401, { error: 'Login ou senha incorretos.' });
      }

      clearFailures(ip);
      res.setHeader('set-cookie', buildSessionCookie());
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      res.setHeader('set-cookie', clearSessionCookie());
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/addons/health' && req.method === 'GET') {
      return handleAdminAddonHealth(req, res);
    }

    if (pathname === '/api/admin/addons/health/check' && req.method === 'POST') {
      return await handleAdminAddonHealthCheck(req, res);
    }

    if (pathname === '/api/admin/frost' && req.method === 'GET') {
      return handleAdminFrostStatus(req, res);
    }

    if (pathname === '/api/admin/frost' && req.method === 'POST') {
      return await handleAdminFrostSave(req, res);
    }

    if (pathname === '/api/admin/reapply' && req.method === 'GET') {
      return await handleAdminReapply(req, res, { dryRun: true });
    }

    if (pathname === '/api/admin/reapply' && req.method === 'POST') {
      return await handleAdminReapply(req, res, { dryRun: false });
    }

    if (
      pathname.startsWith('/api/admin/subscriptions/') &&
      pathname.endsWith('/renew') &&
      req.method === 'POST'
    ) {
      const email = decodeURIComponent(
        pathname.slice('/api/admin/subscriptions/'.length, -'/renew'.length)
      );
      return await handleAdminRenewSubscription(
        req,
        res,
        email,
        await readJson(req)
      );
    }

    if (
      pathname.startsWith('/api/admin/subscriptions/') &&
      pathname.endsWith('/suspend') &&
      req.method === 'POST'
    ) {
      const email = decodeURIComponent(
        pathname.slice('/api/admin/subscriptions/'.length, -'/suspend'.length)
      );
      return await handleAdminSuspendSubscription(req, res, email);
    }

    if (pathname === '/api/admin/stats' && req.method === 'GET') {
      return handleAdminStats(req, res);
    }

    if (pathname === '/api/admin/trials' && req.method === 'GET') {
      return handleAdminTrials(req, res);
    }

    if (
      pathname.startsWith('/api/admin/trials/') &&
      pathname.endsWith('/delete') &&
      req.method === 'POST'
    ) {
      const trialId = pathname.slice('/api/admin/trials/'.length, -'/delete'.length);
      return await handleAdminDeleteTrial(req, res, trialId);
    }

    if (
      pathname.startsWith('/api/admin/trials/') &&
      pathname.endsWith('/demo') &&
      req.method === 'POST'
    ) {
      const trialId = pathname.slice('/api/admin/trials/'.length, -'/demo'.length);
      return await handleAdminTrialDemo(req, res, trialId);
    }

    if (
      pathname.startsWith('/api/admin/trials/') &&
      pathname.endsWith('/suspend') &&
      req.method === 'POST'
    ) {
      const trialId = pathname.slice('/api/admin/trials/'.length, -'/suspend'.length);
      return await handleAdminSuspendTrial(req, res, trialId);
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      if (pathname === '/' || pathname === '/index.html') {
        return await serveStatic(req, res, 'index.html');
      }
      if (pathname === '/configurar' || pathname === '/configurar/') {
        return await serveStatic(req, res, 'configurar.html');
      }
      if (pathname === '/teste' || pathname === '/teste/') {
        return await serveStatic(req, res, 'teste.html');
      }
      if (pathname === '/tutoriais' || pathname === '/tutoriais/') {
        return await serveStatic(req, res, 'tutoriais.html');
      }
      if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
        if (needsSetup()) {
          return await serveStatic(req, res, 'admin-setup.html');
        }
        if (!hasValidSession(req)) {
          return await serveStatic(req, res, 'admin-login.html');
        }
        return await serveStatic(req, res, 'admin.html');
      }
      if (pathname === '/renovar' || pathname.startsWith('/renovar/')) {
        return await serveStatic(req, res, 'renovar.html');
      }
      if (pathname.startsWith('/assets/')) {
        return await serveStatic(req, res, pathname.slice(1));
      }
      return await serveStatic(req, res, pathname.slice(1));
    }

    return sendJson(res, 405, { error: 'Método não permitido.' });
  } catch (error) {
    if (error instanceof StremioError) {
      const status = error.code === 'email_taken' ? 409 : 400;
      return sendJson(res, status, { error: error.message, code: error.code });
    }
    if (error instanceof TrialError) {
      const status =
        error.code === 'trial_used'
          ? 409
          : error.code === 'trial_disabled'
            ? 403
            : 400;
      return sendJson(res, status, { error: error.message, code: error.code });
    }
    if (error?.status) {
      return sendJson(res, error.status, { error: error.message });
    }
    console.error('[erro]', error?.message || error);
    return sendJson(res, 500, { error: 'Erro interno. Tente de novo.' });
  }
});

server.listen(config.port, () => {
  const trial = trialConfig();
  console.log(`Site em ${config.publicUrl}`);
  console.log(`Porta: ${config.port}`);
  console.log(`Banco: ${config.dataDir}`);
  console.log(`Pagamento: ${config.paymentMode}`);
  console.log(
    config.trial.enabled
      ? `Teste gratis: ${trial.label} no plano ${config.trial.planId}`
      : 'Teste gratis: desativado'
  );

  cleanupExpiredTrials().catch((error) =>
    console.error('[teste] limpeza:', error?.message || error)
  );
  cleanupExpiredSubscriptions().catch((error) =>
    console.error('[assinatura] limpeza:', error?.message || error)
  );
  setInterval(() => {
    cleanupExpiredTrials().catch((error) =>
      console.error('[teste] limpeza:', error?.message || error)
    );
    cleanupExpiredSubscriptions().catch((error) =>
      console.error('[assinatura] limpeza:', error?.message || error)
    );
  }, 60 * 1000).unref();

  startAddonHealthMonitor();
});
