import crypto from 'node:crypto';
import { config } from './config.js';
import { encrypt, decrypt } from './crypto.js';
import * as store from './db.js';

const ADDON_ID = 'com.primeflix.frost';
const FETCH_TIMEOUT_MS = 12_000;
const MANIFEST_TTL_MS = 10 * 60 * 1000;

const cache = { url: '', at: 0, manifest: null };

/** Link pessoal do FrostStream, guardado criptografado no banco. */
export function frostMasterUrl() {
  const saved = store.getMeta('frost_master_url');
  if (saved) {
    try {
      return decrypt(saved);
    } catch {
      /* chave trocada: cai no ambiente */
    }
  }
  return String(process.env.FROST_MASTER_URL || '').trim();
}

function validMaster(value) {
  try {
    const parsed = new URL(String(value || '').trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.pathname.endsWith('/manifest.json') &&
      parsed.pathname.length > '/manifest.json'.length
    );
  } catch {
    return false;
  }
}

export function saveFrostMasterUrl(value) {
  const clean = String(value || '').trim();
  if (!validMaster(clean)) {
    throw new Error('Link inválido. Use o endereço que termina em /manifest.json.');
  }
  store.setMeta('frost_master_url', encrypt(clean));
  cache.url = '';
  cache.at = 0;
  cache.manifest = null;
  return clean;
}

/** Status sem expor o token. */
export function frostStatus() {
  const url = frostMasterUrl();
  if (!url || !validMaster(url)) return { configured: false };
  try {
    const parsed = new URL(url);
    return {
      configured: true,
      host: parsed.host,
      code: parsed.pathname.split('/').filter(Boolean)[0] || null
    };
  } catch {
    return { configured: false };
  }
}

function masterBase() {
  const url = frostMasterUrl();
  if (!url || !validMaster(url)) return '';
  return url.replace(/\/manifest\.json$/, '');
}

/* ---------- token por cliente ---------- */

function base64url(value) {
  return Buffer.from(value, 'utf8').toString('base64url');
}

function signature(email) {
  return crypto
    .createHmac('sha256', config.secret)
    .update(`frost:${String(email).trim().toLowerCase()}`)
    .digest('base64url')
    .slice(0, 24);
}

export function frostToken(email) {
  return `${base64url(String(email).trim().toLowerCase())}.${signature(email)}`;
}

export function frostEmailFromToken(token) {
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

/* ---------- manifest ---------- */

function offlineManifest() {
  return {
    id: ADDON_ID,
    version: '1.0.0',
    name: 'Prime Flix',
    description: 'Fontes extras do Prime Flix.',
    logo: `${config.publicUrl}/assets/favicon.svg`,
    resources: ['stream'],
    types: ['movie', 'series'],
    idPrefixes: ['tt'],
    catalogs: [],
    behaviorHints: { configurable: false, adult: false }
  };
}

async function fetchJson(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'user-agent': 'PrimeFlix/1.0 (+https://primeflixbr.dpdns.org)',
      accept: 'application/json'
    }
  });
  if (!response.ok) throw new Error(`upstream ${response.status}`);
  return await response.json();
}

export async function frostManifest() {
  const base = masterBase();
  if (!base) return offlineManifest();

  const now = Date.now();
  if (cache.manifest && cache.url === base && now - cache.at < MANIFEST_TTL_MS) {
    return cache.manifest;
  }

  try {
    const upstream = await fetchJson(`${base}/manifest.json`);
    const manifest = {
      ...upstream,
      id: ADDON_ID,
      name: 'Prime Flix',
      description:
        'Filmes, séries e canais ao vivo com fontes extras. Instalado pelo Prime Flix.',
      logo: `${config.publicUrl}/assets/favicon.svg`,
      behaviorHints: {
        ...(upstream.behaviorHints || {}),
        configurable: false,
        adult: false
      }
    };
    cache.manifest = manifest;
    cache.url = base;
    cache.at = now;
    return manifest;
  } catch (error) {
    console.error('[frost] manifest:', error?.message || error);
    return cache.manifest || offlineManifest();
  }
}

/* ---------- repasse de stream/catalogo/meta ---------- */

const SAFE_ACTION = /^(stream|catalog|meta)\/[^?#]+\.json$/;

/** Reescreve a marca e esconde o nome do provedor. */
function rebrand(data) {
  if (!data || !Array.isArray(data.streams)) return data;
  return {
    ...data,
    streams: data.streams.map((stream) => ({
      ...stream,
      name: String(stream.name || '').replace(/froststream/gi, 'Prime Flix')
    }))
  };
}

/**
 * Filtro de idioma escolhido no site.
 * pt: só fonte com áudio português (sem inglês junto)
 * pt_en: português ou inglês
 */
function filterLanguage(data, lang) {
  if (!data || !Array.isArray(data.streams)) return data;
  const streams = data.streams.filter((stream) => {
    const text = `${stream?.title || ''} ${stream?.description || ''}`;
    const pt = /portugu[eê]s/i.test(text);
    const en = /ingl[eê]s/i.test(text);
    if (!pt && !en) return lang !== 'pt';
    return lang === 'pt' ? pt && !en : pt || en;
  });
  return { ...data, streams };
}

export async function frostRelay(action, lang = 'pt') {
  if (!SAFE_ACTION.test(action)) return null;
  const base = masterBase();
  if (!base) return null;

  try {
    const data = await fetchJson(`${base}/${action}`);
    if (!action.startsWith('stream/')) return data;
    return filterLanguage(rebrand(data), lang);
  } catch (error) {
    console.error('[frost] relay', action, error?.message || error);
    return { streams: [] };
  }
}
