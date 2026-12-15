import crypto from 'node:crypto';
import { config } from './config.js';
import { encrypt, decrypt } from './crypto.js';
import * as store from './db.js';

const ADDON_ID = 'com.primeflix.frost';
const FETCH_TIMEOUT_MS = 12_000;
const MANIFEST_TTL_MS = 10 * 60 * 1000;

const cache = { url: '', at: 0, manifest: null };

/** Repasse recente do FrostStream (stream/catalogo/meta). */
const RELAY_TTL_MS = 60_000;
const RELAY_MAX = 200;
const relayCache = new Map();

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

/* ---------- idioma ---------- */

/**
 * O FrostStream marca o idioma de cada fonte no titulo
 * ("🌎 Português · Inglês"). Lemos essa linha em vez de adivinhar.
 */
const LANGUAGE_ALIASES = [
  ['pt', ['portugues', 'portuguese']],
  ['en', ['ingles', 'english']],
  ['es', ['espanhol', 'espanol', 'spanish', 'latino']],
  ['fr', ['frances', 'french']],
  ['de', ['alemao', 'german']],
  ['it', ['italiano', 'italian']],
  ['ja', ['japones', 'japanese']],
  ['ko', ['coreano', 'korean']],
  ['zh', ['chines', 'chinese', 'mandarim', 'mandarin']],
  ['ru', ['russo', 'russian']],
  ['ar', ['arabe', 'arabic']],
  ['hi', ['hindi']],
  ['tr', ['turco', 'turkish']],
  ['pl', ['polones', 'polish']],
  ['th', ['tailandes', 'thai']],
  ['id', ['indonesio', 'indonesian']]
];

const LANGUAGE_MATCHERS = LANGUAGE_ALIASES.map(([code, words]) => ({
  code,
  test: new RegExp(`\\b(${words.join('|')})\\b`)
}));

/** Opcoes do campo "Idioma secundario" no site. */
export const frostSecondaryLanguages = [
  { value: 'none', label: 'Nenhum (só português)' },
  { value: 'en', label: 'Inglês' },
  { value: 'es', label: 'Espanhol' },
  { value: 'fr', label: 'Francês' },
  { value: 'de', label: 'Alemão' },
  { value: 'it', label: 'Italiano' },
  { value: 'ja', label: 'Japonês' },
  { value: 'ko', label: 'Coreano' },
  { value: 'zh', label: 'Chinês' },
  { value: 'ru', label: 'Russo' },
  { value: 'ar', label: 'Árabe' },
  { value: 'hi', label: 'Hindi' },
  { value: 'tr', label: 'Turco' },
  { value: 'pl', label: 'Polonês' },
  { value: 'th', label: 'Tailandês' },
  { value: 'id', label: 'Indonésio' }
];

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function languagesIn(text) {
  const clean = normalizeText(text);
  const found = new Set();
  for (const matcher of LANGUAGE_MATCHERS) {
    if (matcher.test.test(clean)) found.add(matcher.code);
  }
  return found;
}

/**
 * Codigo de idioma que fica na URL do addon: pt-none, pt-en, pt-es...
 * "pt" e "pt_en" continuam valendo para nao quebrar link ja instalado.
 */
export function normalizeFrostLang(code) {
  const clean = String(code || '').trim().toLowerCase().replace(/_/g, '-');
  if (!/^pt(-(none|[a-z]{2,3}))?$/.test(clean)) return null;
  return clean === 'pt' ? 'pt-none' : clean;
}

function desiredLanguages(code) {
  const extra = (normalizeFrostLang(code) || 'pt-none').split('-')[1];
  return extra && extra !== 'none' ? ['pt', extra] : ['pt'];
}

/** Le o idioma de uma URL ja instalada: .../addon/frost/<token>/pt-en/manifest.json */
export function frostLangFromUrl(url) {
  try {
    const parts = new URL(url).pathname.split('/').filter(Boolean);
    if (parts[0] !== 'addon' || parts[1] !== 'frost') return null;
    return normalizeFrostLang(parts[3]);
  } catch {
    return null;
  }
}

/**
 * Mantem a fonte se todos os idiomas dela estao na escolha do cliente.
 * Fonte sem marcacao de idioma passa sempre (nao da para julgar).
 */
function filterLanguage(data, code) {
  if (!data || !Array.isArray(data.streams)) return data;
  const wanted = new Set(desiredLanguages(code));
  const streams = data.streams.filter((stream) => {
    const langs = languagesIn(
      `${stream?.title || ''} ${stream?.description || ''} ${stream?.name || ''}`
    );
    if (!langs.size) return true;
    for (const lang of langs) {
      if (!wanted.has(lang)) return false;
    }
    return true;
  });
  return { ...data, streams };
}

export async function frostRelay(action, code = 'pt-none') {
  if (!SAFE_ACTION.test(action)) return null;
  const base = masterBase();
  if (!base) return null;

  // Repeticao dentro de 1 minuto sai da memoria: responde na hora, como o Torrentio.
  // O cache guarda a resposta do provedor e o idioma entra por cima, porque cada
  // cliente escolheu um secundario diferente.
  const cached = relayCache.get(action);
  let raw;
  if (cached && Date.now() - cached.at < RELAY_TTL_MS) {
    raw = cached.data;
  } else {
    try {
      raw = await fetchJson(`${base}/${action}`);
    } catch (error) {
      console.error('[frost] relay', action, error?.message || error);
      return { streams: [] };
    }
    if (relayCache.size >= RELAY_MAX) {
      relayCache.delete(relayCache.keys().next().value);
    }
    relayCache.set(action, { at: Date.now(), data: raw });
  }

  if (!action.startsWith('stream/')) return raw;
  const lang = normalizeFrostLang(code) || 'pt-none';
  return filterLanguage(rebrand(raw), lang);
}
