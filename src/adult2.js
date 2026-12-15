import { config } from './config.js';

/**
 * Segundo addon +18, atras do nosso dominio.
 *
 * Este e o "Adult Stremio Addon" (catalogos por estudio, atriz e tag).
 * O endereco do provedor carrega um token pessoal no caminho: o cliente
 * nunca ve esse token, so o endereco do Prime Flix.
 */

const UPSTREAM_ROOT =
  'https://asa.00696900.xyz/lTUw-BcFTg-HADsmR3o_ER7M1tKNBcjFBKe3Eq36OWRul3cG5LvLG1OpUS6dIfAbjj-KsReqhAax_RKl_JM9Cf4iF-rKWWZLbfIbmpd8AA8x8-hCZUcxkX9Uw9D8GKVP-fNxNT18TgkZnVYZQkIfg_-qgFuToU4ZZMsY9zyvIYQaEDqbXtD06MtlJnLxJsmEVj9dRdA3cdEngG5RD2U0WxZBlU0BtKEChgFZDLiEIeR4i6IFV8dj3R6jnqHdbA6Dao1QR0thbZuNwHxFoE-2ijxob-OO5StDtDIl9p_3TJcP0G6FObcKoBcwx2NfwMpqPI5SpA';

const ADDON_ID = 'com.primeflix.adult2';
const ADDON_NAME = 'Prime Flix +18 Catálogos';
const ADDON_DESCRIPTION = 'Conteúdo adulto do Prime Flix, com catálogos por estudio.';
const FETCH_TIMEOUT_MS = 15_000;
const MANIFEST_TTL_MS = 10 * 60 * 1000;

const cache = { at: 0, manifest: null };

function offlineManifest() {
  return {
    id: ADDON_ID,
    version: '1.0.0',
    name: ADDON_NAME,
    description: ADDON_DESCRIPTION,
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

export async function adult2Manifest() {
  const now = Date.now();
  if (cache.manifest && now - cache.at < MANIFEST_TTL_MS) return cache.manifest;

  let upstream;
  try {
    upstream = await fetchJson(`${UPSTREAM_ROOT}/manifest.json`);
  } catch (error) {
    console.error('[adulto2] manifest:', error?.message || error);
    return cache.manifest || offlineManifest();
  }

  const manifest = {
    ...upstream,
    id: ADDON_ID,
    name: ADDON_NAME,
    description: ADDON_DESCRIPTION,
    logo: `${config.publicUrl}/assets/favicon.svg`,
    behaviorHints: { ...(upstream.behaviorHints || {}), adult: true }
  };

  cache.manifest = manifest;
  cache.at = now;
  return manifest;
}

const SAFE_ACTION = /^(catalog|meta|stream)\/[^?#]+\.json$/;

export async function adult2Relay(action) {
  if (!SAFE_ACTION.test(action)) return null;
  try {
    return await fetchJson(`${UPSTREAM_ROOT}/${action}`);
  } catch (error) {
    console.error('[adulto2] relay', action, error?.message || error);
    return action.startsWith('stream/') ? { streams: [] } : { metas: [] };
  }
}
