import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

const db = new DatabaseSync(path.join(config.dataDir, 'app.db'));
db.exec('PRAGMA journal_mode = WAL;');

db.exec(`
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    plan_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    provider TEXT,
    provider_ref TEXT,
    created_at INTEGER NOT NULL,
    paid_at INTEGER,
    used_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS installs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id TEXT NOT NULL,
    added INTEGER NOT NULL DEFAULT 0,
    skipped INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trials (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    email_key TEXT NOT NULL UNIQUE,
    plan_id TEXT NOT NULL,
    auth_key_encrypted TEXT NOT NULL,
    password_encrypted TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    converted_at INTEGER,
    deleted_at INTEGER,
    last_error TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_trials_status_expires
    ON trials(status, expires_at);

  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    email_key TEXT NOT NULL UNIQUE,
    plan_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    auth_key_encrypted TEXT,
    addons_json TEXT,
    last_order_id TEXT,
    last_payment_at INTEGER,
    suspended_at INTEGER,
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_subscriptions_status_expires
    ON subscriptions(status, expires_at);

  CREATE TABLE IF NOT EXISTS addon_health (
    key TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    ok INTEGER NOT NULL,
    latency_ms INTEGER,
    error TEXT,
    checked_at INTEGER NOT NULL,
    consecutive_failures INTEGER NOT NULL DEFAULT 0,
    last_ok_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at INTEGER NOT NULL
  );
`);

/** Adiciona uma coluna nova sem quebrar bancos que ja existem. */
function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('orders', 'email', 'TEXT');
ensureColumn('trials', 'password_encrypted', 'TEXT');
ensureColumn('trials', 'configs_json', 'TEXT');
ensureColumn('subscriptions', 'configs_json', 'TEXT');
ensureColumn('addon_health', 'version', 'TEXT');
ensureColumn('addon_health', 'version_changed_at', 'INTEGER');
ensureColumn('addon_health', 'previous_version', 'TEXT');
ensureColumn('addon_health', 'addon_name', 'TEXT');

/* pagamento: metodo escolhido e o Pix gerado na hora */
ensureColumn('orders', 'method', 'TEXT');
ensureColumn('orders', 'pix_code', 'TEXT');
ensureColumn('orders', 'pix_image', 'TEXT');
ensureColumn('orders', 'pix_expires_at', 'INTEGER');

/* assinatura no cartao: o Mercado Pago cobra sozinho a cada ciclo */
ensureColumn('subscriptions', 'mp_preapproval_id', 'TEXT');
ensureColumn('subscriptions', 'auto_renew', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('subscriptions', 'mp_status', 'TEXT');

/* teste: carencia apos vencer (mostra renovacao) antes de apagar de vez */
ensureColumn('trials', 'suspended_at', 'INTEGER');

const stmts = {
  insertOrder: db.prepare(
    'INSERT INTO orders (id, plan_id, amount_cents, status, provider, email, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ),
  getOrder: db.prepare('SELECT * FROM orders WHERE id = ?'),
  getOrderByRef: db.prepare('SELECT * FROM orders WHERE provider_ref = ?'),
  listOrders: db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT ?'),
  markPaid: db.prepare(
    "UPDATE orders SET status = 'paid', paid_at = ?, provider_ref = COALESCE(?, provider_ref) WHERE id = ? AND status = 'pending'"
  ),
  markPaidByRef: db.prepare(
    "UPDATE orders SET status = 'paid', paid_at = ? WHERE provider_ref = ? AND status = 'pending'"
  ),
  markUsed: db.prepare(
    "UPDATE orders SET status = 'used', used_at = ? WHERE id = ? AND status = 'paid'"
  ),
  setProviderRef: db.prepare('UPDATE orders SET provider_ref = ? WHERE id = ?'),
  setOrderEmail: db.prepare('UPDATE orders SET email = ? WHERE id = ?'),
  setOrderMethod: db.prepare('UPDATE orders SET method = ? WHERE id = ?'),
  setOrderPix: db.prepare(
    'UPDATE orders SET pix_code = ?, pix_image = ?, pix_expires_at = ?, provider_ref = COALESCE(?, provider_ref) WHERE id = ?'
  ),
  insertInstall: db.prepare(
    'INSERT INTO installs (plan_id, added, skipped, failed, created_at) VALUES (?, ?, ?, ?, ?)'
  ),
  stats: db.prepare('SELECT COUNT(*) AS total FROM installs'),

  insertTrial: db.prepare(
    'INSERT INTO trials (id, email, email_key, plan_id, auth_key_encrypted, password_encrypted, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ),
  getTrialById: db.prepare('SELECT * FROM trials WHERE id = ?'),
  getTrialByEmail: db.prepare('SELECT * FROM trials WHERE email_key = ?'),
  getActiveTrialByEmail: db.prepare(
    "SELECT * FROM trials WHERE email_key = ? AND status = 'active' AND expires_at > ?"
  ),
  listTrials: db.prepare('SELECT * FROM trials ORDER BY created_at DESC'),
  /* vencidos ha pouco: removem conteudo, mas mantem o aviso de renovacao */
  listTrialsToSuspend: db.prepare(
    "SELECT t.* FROM trials t WHERE t.status IN ('active', 'expired') AND t.expires_at <= ? AND t.suspended_at IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.email_key = t.email_key) " +
      'ORDER BY t.expires_at ASC'
  ),
  /* vencidos ha tempo demais sem virar assinatura: ai sim apaga tudo */
  listTrialsToDelete: db.prepare(
    "SELECT t.* FROM trials t WHERE t.status = 'expired' AND COALESCE(t.suspended_at, t.expires_at) <= ? " +
      "AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.email_key = t.email_key) " +
      'ORDER BY t.expires_at ASC'
  ),
  markTrialConverted: db.prepare(
    "UPDATE trials SET status = 'converted', converted_at = ? WHERE email_key = ? AND status IN ('active', 'expired')"
  ),
  markTrialSuspended: db.prepare(
    "UPDATE trials SET status = 'expired', suspended_at = ?, last_error = NULL WHERE id = ? AND status IN ('active', 'expired') AND suspended_at IS NULL"
  ),
  markTrialDeleted: db.prepare(
    "UPDATE trials SET status = 'deleted', deleted_at = ?, last_error = NULL WHERE id = ?"
  ),
  markTrialDeleteFailed: db.prepare(
    "UPDATE trials SET status = 'expired', last_error = ? WHERE id = ?"
  ),
  setTrialConfigs: db.prepare(
    'UPDATE trials SET configs_json = ? WHERE email_key = ?'
  ),

  upsertAddonHealth: db.prepare(
    'INSERT INTO addon_health (key, title, url, ok, latency_ms, error, checked_at, consecutive_failures, last_ok_at, version, version_changed_at, previous_version, addon_name) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET title = excluded.title, url = excluded.url, ok = excluded.ok, ' +
      'latency_ms = excluded.latency_ms, error = excluded.error, checked_at = excluded.checked_at, ' +
      'consecutive_failures = excluded.consecutive_failures, last_ok_at = excluded.last_ok_at, ' +
      'version = excluded.version, version_changed_at = excluded.version_changed_at, previous_version = excluded.previous_version, ' +
      'addon_name = excluded.addon_name'
  ),
  listAddonHealth: db.prepare(
    'SELECT * FROM addon_health ORDER BY ok ASC, consecutive_failures DESC, title ASC'
  ),

  getMeta: db.prepare('SELECT value FROM meta WHERE key = ?'),
  setMeta: db.prepare(
    'INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  ),
  deleteMeta: db.prepare('DELETE FROM meta WHERE key = ?'),

  insertSubscription: db.prepare(
    "INSERT INTO subscriptions (id, email, email_key, plan_id, status, started_at, expires_at, last_order_id, last_payment_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)"
  ),
  getSubscriptionByEmail: db.prepare(
    'SELECT * FROM subscriptions WHERE email_key = ?'
  ),
  listSubscriptions: db.prepare(
    'SELECT * FROM subscriptions ORDER BY expires_at ASC'
  ),
  listSubscriptionsToSuspend: db.prepare(
    "SELECT * FROM subscriptions WHERE status = 'active' AND expires_at <= ? ORDER BY expires_at ASC"
  ),
  renewSubscription: db.prepare(
    "UPDATE subscriptions SET plan_id = ?, status = 'active', expires_at = ?, last_order_id = COALESCE(?, last_order_id), last_payment_at = ?, suspended_at = NULL, last_error = NULL, updated_at = ? WHERE email_key = ?"
  ),
  attachSubscriptionAccount: db.prepare(
    'UPDATE subscriptions SET auth_key_encrypted = COALESCE(?, auth_key_encrypted), addons_json = COALESCE(?, addons_json), updated_at = ? WHERE email_key = ?'
  ),
  setSubscriptionConfigs: db.prepare(
    'UPDATE subscriptions SET configs_json = ?, updated_at = ? WHERE email_key = ?'
  ),
  markSubscriptionSuspended: db.prepare(
    "UPDATE subscriptions SET status = 'suspended', suspended_at = ?, last_error = ?, updated_at = ? WHERE email_key = ?"
  ),
  markSubscriptionError: db.prepare(
    'UPDATE subscriptions SET last_error = ?, updated_at = ? WHERE email_key = ?'
  ),
  setSubscriptionPreapproval: db.prepare(
    'UPDATE subscriptions SET mp_preapproval_id = ?, auto_renew = ?, mp_status = ?, updated_at = ? WHERE email_key = ?'
  )
};

export function createOrder({ id, planId, amountCents, status = 'pending', provider = null, email = null }) {
  stmts.insertOrder.run(
    id,
    planId,
    amountCents,
    status,
    provider,
    email ? String(email).trim() : null,
    Date.now()
  );
  return stmts.getOrder.get(id);
}

export function getOrder(id) {
  return stmts.getOrder.get(id) ?? null;
}

export function listOrders(limit = 100) {
  return stmts.listOrders.all(limit);
}

/** Consolida o WAL no arquivo principal antes de baixar um backup. */
export function checkpointDatabase() {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
}

export function markOrderPaid(id, providerRef = null) {
  const order = stmts.getOrder.get(id);
  stmts.markPaid.run(Date.now(), providerRef, id);
  if (order?.email) markTrialConverted(order.email);
  return getOrder(id);
}

export function markOrderPaidByRef(providerRef) {
  const order = stmts.getOrderByRef.get(providerRef);
  stmts.markPaidByRef.run(Date.now(), providerRef);
  if (order?.email) markTrialConverted(order.email);
}

export function markOrderUsed(id) {
  return stmts.markUsed.run(Date.now(), id).changes > 0;
}

export function setProviderRef(id, ref) {
  stmts.setProviderRef.run(ref, id);
}

export function setOrderEmail(id, email) {
  stmts.setOrderEmail.run(String(email).trim(), id);
  return getOrder(id);
}

/** Guarda o metodo escolhido no checkout: 'pix' ou 'card'. */
export function setOrderMethod(id, method) {
  stmts.setOrderMethod.run(method, id);
  return getOrder(id);
}

/** Guarda o Pix gerado (copia e cola + QR) para o pedido. */
export function setOrderPix(id, { code = null, image = null, expiresAt = null, providerRef = null } = {}) {
  stmts.setOrderPix.run(code, image, expiresAt, providerRef, id);
  return getOrder(id);
}

/** Liga a assinatura do Mercado Pago ao assinante. */
export function setSubscriptionPreapproval(email, { preapprovalId = null, status = null, autoRenew = true } = {}) {
  const key = String(email || '').trim().toLowerCase();
  stmts.setSubscriptionPreapproval.run(
    preapprovalId,
    autoRenew ? 1 : 0,
    status,
    Date.now(),
    key
  );
  return getSubscriptionByEmail(key);
}

export function logInstall({ planId, added, skipped, failed }) {
  stmts.insertInstall.run(planId, added, skipped, failed, Date.now());
}

export function totalInstalls() {
  return stmts.stats.get()?.total ?? 0;
}

/* ---------- testes gratis ---------- */

export function createTrial({ id, email, planId, authKeyEncrypted, passwordEncrypted = null, expiresAt }) {
  const trimmed = String(email).trim();
  stmts.insertTrial.run(
    id,
    trimmed,
    trimmed.toLowerCase(),
    planId,
    authKeyEncrypted,
    passwordEncrypted,
    'active',
    Date.now(),
    expiresAt
  );
  return getTrialById(id);
}

export function getTrialById(id) {
  return stmts.getTrialById.get(id) ?? null;
}

export function getTrialByEmail(email) {
  return stmts.getTrialByEmail.get(String(email).trim().toLowerCase()) ?? null;
}

export function getActiveTrialByEmail(email) {
  return (
    stmts.getActiveTrialByEmail.get(
      String(email).trim().toLowerCase(),
      Date.now()
    ) ?? null
  );
}

export function listTrials() {
  return stmts.listTrials.all();
}

export function listTrialsToSuspend(now = Date.now()) {
  return stmts.listTrialsToSuspend.all(now);
}

export function listTrialsToDelete(graceMs = 7 * 24 * 60 * 60 * 1000, now = Date.now()) {
  return stmts.listTrialsToDelete.all(now - Math.max(0, Number(graceMs) || 0));
}

export function markTrialConverted(email) {
  stmts.markTrialConverted.run(Date.now(), String(email).trim().toLowerCase());
}

export function markTrialSuspended(id, at = Date.now()) {
  return stmts.markTrialSuspended.run(at, id).changes > 0;
}

export function markTrialDeleted(id) {
  stmts.markTrialDeleted.run(Date.now(), id);
}

export function markTrialDeleteFailed(id, message) {
  stmts.markTrialDeleteFailed.run(String(message || 'erro').slice(0, 500), id);
}

/* ---------- assinaturas ---------- */

export function createSubscription({
  id,
  email,
  planId,
  startedAt,
  expiresAt,
  lastOrderId = null,
  lastPaymentAt = null
}) {
  const trimmed = String(email).trim();
  const now = Date.now();
  stmts.insertSubscription.run(
    id,
    trimmed,
    trimmed.toLowerCase(),
    planId,
    startedAt,
    expiresAt,
    lastOrderId,
    lastPaymentAt ?? startedAt,
    now,
    now
  );
  return getSubscriptionByEmail(trimmed);
}

export function getSubscriptionByEmail(email) {
  return (
    stmts.getSubscriptionByEmail.get(String(email).trim().toLowerCase()) ?? null
  );
}

export function listSubscriptions() {
  return stmts.listSubscriptions.all();
}

export function listSubscriptionsToSuspend(now = Date.now()) {
  return stmts.listSubscriptionsToSuspend.all(now);
}

export function renewSubscription({
  email,
  planId,
  expiresAt,
  paidAt = Date.now(),
  orderId = null
}) {
  stmts.renewSubscription.run(
    planId,
    expiresAt,
    orderId,
    paidAt,
    Date.now(),
    String(email).trim().toLowerCase()
  );
  return getSubscriptionByEmail(email);
}

export function attachSubscriptionAccount({
  email,
  authKeyEncrypted = null,
  addonsJson = null
}) {
  stmts.attachSubscriptionAccount.run(
    authKeyEncrypted,
    addonsJson,
    Date.now(),
    String(email).trim().toLowerCase()
  );
  return getSubscriptionByEmail(email);
}

/**
 * Guarda as escolhas do configurador (qualidades, audio, idiomas, catalogos)
 * para o reapply nao trocar o addon do cliente pela configuracao padrao.
 */
export function saveAccountConfigs(email, configs) {
  const key = String(email).trim().toLowerCase();
  const json = JSON.stringify(configs && typeof configs === 'object' ? configs : {});
  stmts.setTrialConfigs.run(json, key);
  stmts.setSubscriptionConfigs.run(json, Date.now(), key);
}

export function markSubscriptionSuspended(email, message = null, at = Date.now()) {
  stmts.markSubscriptionSuspended.run(
    at,
    message ? String(message).slice(0, 500) : null,
    Date.now(),
    String(email).trim().toLowerCase()
  );
  return getSubscriptionByEmail(email);
}

export function markSubscriptionError(email, message) {
  stmts.markSubscriptionError.run(
    String(message || 'erro').slice(0, 500),
    Date.now(),
    String(email).trim().toLowerCase()
  );
  return getSubscriptionByEmail(email);
}

/* ---------- saúde dos addons ---------- */

export function recordAddonHealth({
  key,
  title,
  url,
  ok,
  latencyMs = null,
  error = null,
  version = null,
  addonName = null,
  checkedAt = Date.now()
}) {
  const previous = stmts.listAddonHealth.all().find((item) => item.key === key);
  const failures = ok ? 0 : (previous?.consecutive_failures || 0) + 1;
  const lastOkAt = ok ? checkedAt : previous?.last_ok_at ?? null;

  // Versao so muda quando o manifesto responde; falha nao apaga a ultima conhecida.
  const nextVersion = version || previous?.version || null;
  const changed = Boolean(version) && Boolean(previous?.version) && version !== previous.version;
  const versionChangedAt = changed
    ? checkedAt
    : previous?.version_changed_at ?? null;
  const previousVersion = changed
    ? previous?.version || null
    : previous?.previous_version ?? null;
  const nextName = addonName || previous?.addon_name || null;

  stmts.upsertAddonHealth.run(
    key,
    title,
    url,
    ok ? 1 : 0,
    latencyMs,
    error ? String(error).slice(0, 500) : null,
    checkedAt,
    failures,
    lastOkAt,
    nextVersion,
    versionChangedAt,
    previousVersion,
    nextName
  );
  return { key, ok, failures, latencyMs, version: nextVersion, changed };
}

export function listAddonHealth() {
  return stmts.listAddonHealth.all();
}

export function getMeta(key) {
  const row = stmts.getMeta.get(String(key));
  return row?.value ?? null;
}

export function setMeta(key, value) {
  stmts.setMeta.run(String(key), value == null ? null : String(value), Date.now());
}

/**
 * Simulacao de vencimento do teste, so para conferir a tela.
 * Fica no banco, nao mexe na data real e nao apaga a conta.
 */
export function setTrialDemoState(emailKey, state) {
  const key = `trial_demo:${String(emailKey)}`;
  if (!state) {
    stmts.deleteMeta.run(key);
    return;
  }
  stmts.setMeta.run(key, String(state), Date.now());
}

export function getTrialDemoState(emailKey) {
  if (!emailKey) return null;
  const row = stmts.getMeta.get(`trial_demo:${String(emailKey)}`);
  return row?.value || null;
}
