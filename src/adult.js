import { config } from './config.js';

/**
 * Addon +18 atras do nosso dominio.
 *
 * Muita operadora e muitos aparelhos bloqueiam o dominio do provedor
 * ("Failed to fetch" dentro do Stremio). Aqui o app fala so com
 * primeflixbr.dpdns.org e o servidor busca o resto.
 */

const UPSTREAM = 'https://dirty-pink.ers.pw';
const ADDON_ID = 'com.primeflix.adult';
const FETCH_TIMEOUT_MS = 15_000;
const MANIFEST_TTL_MS = 10 * 60 * 1000;

const cache = { at: 0, manifest: null };

function offlineManifest() {
  return {
    id: ADDON_ID,
    version: '1.0.0',
    name: 'Prime Flix +18',
    description: 'Conteúdo adulto do Prime Flix.',
    logo: `${config.publicUrl}/assets/favicon.svg`,
    resources: ['catalog', 'meta', 'stream'],
    types: ['movie'],
    catalogs: [],
    behaviorHints: { adult: true }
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

export async function adultManifest() {
  const now = Date.now();
  if (cache.manifest && now - cache.at < MANIFEST_TTL_MS) return cache.manifest;

  let upstream;
  try {
    upstream = await fetchJson(`${UPSTREAM}/manifest.json`);
  } catch (error) {
    console.error('[adulto] manifest:', error?.message || error);
    return cache.manifest || offlineManifest();
  }

  const manifest = {
    ...upstream,
    id: ADDON_ID,
    name: 'Prime Flix +18',
    description: 'Conteúdo adulto do Prime Flix.',
    logo: `${config.publicUrl}/assets/favicon.svg`,
    behaviorHints: { ...(upstream.behaviorHints || {}), adult: true }
  };

  cache.manifest = manifest;
  cache.at = now;
  return manifest;
}

const SAFE_ACTION = /^(catalog|meta|stream)\/[^?#]+\.json$/;

export async function adultRelay(action) {
  if (!SAFE_ACTION.test(action)) return null;
  try {
    return await fetchJson(`${UPSTREAM}/${action}`);
  } catch (error) {
    console.error('[adulto] relay', action, error?.message || error);
    return action.startsWith('stream/') ? { streams: [] } : { metas: [] };
  }
}
