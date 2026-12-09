import crypto from 'node:crypto';
import { config } from './config.js';

const COOKIE_NAME = 'pf_admin';
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const BLOCK_MS = 15 * 60 * 1000;

/** Login so vale se as duas variaveis existirem no deploy. */
export function adminAuthEnabled() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function adminUser() {
  return (process.env.ADMIN_USER || 'admin').trim();
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

export function checkCredentials(user, password) {
  if (!adminAuthEnabled()) return false;
  return safeEqual(String(user || '').trim().toLowerCase(), adminUser().toLowerCase()) &&
    safeEqual(String(password || ''), String(process.env.ADMIN_PASSWORD));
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
  if (!adminAuthEnabled()) return true;
  const raw = readCookie(req, COOKIE_NAME);
  if (!raw) return false;
  const [expRaw, sig] = raw.split('.');
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < Date.now() || !sig) return false;
  const expected = sign(exp);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}
