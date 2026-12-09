import crypto from 'node:crypto';
import { config } from './config.js';
import * as store from './db.js';

const COOKIE_NAME = 'pf_admin';
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const BLOCK_MS = 15 * 60 * 1000;

/** Login salvo no banco (criado na primeira visita). */
function dbCredentials() {
  const user = store.getMeta('admin_user');
  const hash = store.getMeta('admin_password_hash');
  return user && hash ? { user, hash } : null;
}

/** Login do deploy, usado so quando ainda nao existe login no banco. */
function envPassword() {
  return process.env.ADMIN_PASSWORD || '';
}

function envUser() {
  return (process.env.ADMIN_USER || 'admin').trim();
}

/** Ainda nao existe login nenhum: a tela de cadastro aparece. */
export function needsSetup() {
  return !dbCredentials() && !envPassword();
}

/** Login so vale se existir no banco ou no deploy. */
export function adminAuthEnabled() {
  return Boolean(dbCredentials() || envPassword());
}

export function currentUser() {
  return dbCredentials()?.user || envUser();
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${key}`;
}

function verifyHash(password, stored) {
  const [algo, salt, key] = String(stored).split('$');
  if (algo !== 'scrypt' || !salt || !key) return false;
  const calculated = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(key, 'hex');
  return (
    calculated.length === expected.length &&
    crypto.timingSafeEqual(calculated, expected)
  );
}

/** Cria (ou troca) o login salvo no banco. */
export function setCredentials(user, password) {
  const clean = String(user || '').trim();
  store.setMeta('admin_user', clean);
  store.setMeta('admin_password_hash', hashPassword(password));
  return { user: clean };
}

export function checkCredentials(user, password) {
  const creds = dbCredentials();
  if (creds) {
    return (
      safeEqual(String(user || '').trim().toLowerCase(), creds.user.toLowerCase()) &&
      verifyHash(password, creds.hash)
    );
  }
  if (!envPassword()) return false;
  return (
    safeEqual(String(user || '').trim().toLowerCase(), envUser().toLowerCase()) &&
    safeEqual(String(password || ''), envPassword())
  );
}

/* ---------- tentativas ---------- */

const attempts = new Map();

export function isBlocked(ip) {
  const entry = attempts.get(ip);
  if (!entry) return 0;
  if (entry.until && entry.until > Date.now()) {
    return Math.ceil((entry.until - Date.now()) / 60000);
  }
  return 0;
}

export function registerFailure(ip) {
  const entry = attempts.get(ip) || { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= MAX_ATTEMPTS) {
    entry.count = 0;
    entry.until = Date.now() + BLOCK_MS;
  }
  attempts.set(ip, entry);
  return entry;
}

export function clearFailures(ip) {
  attempts.delete(ip);
}

/* ---------- sessao ---------- */

function sign(exp) {
  return crypto
    .createHmac('sha256', config.secret)
    .update(`admin:${exp}`)
    .digest('base64url');
}

export function buildSessionCookie() {
  const exp = Date.now() + SESSION_MS;
  const value = `${exp}.${sign(exp)}`;
  const secure = String(config.publicUrl || '').startsWith('https://') ? '; Secure' : '';
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(
    SESSION_MS / 1000
  )}${secure}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function hasValidSession(req) {
  if (!adminAuthEnabled()) return false;
  const raw = readCookie(req, COOKIE_NAME);
  if (!raw) return false;
  const [expRaw, sig] = raw.split('.');
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Date.now() || !sig) return false;
  const expected = sign(exp);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
