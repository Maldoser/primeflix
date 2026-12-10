/**
 * Limpeza da colecao de addons na hora de instalar.
 *
 * Contas novas da Stremio ja nascem com addons que atrapalham a experiencia:
 * o WatchHub (loja de aluguel) e os addons de legenda automatica
 * (OpenSubtitles). Legenda vinda desses addons chega fora de sincronia e o
 * cliente nao sabe desligar, entao removemos na instalacao.
 *
 * Para voltar atras: REMOVE_SUBTITLES=false no .env.
 */

const WATCHHUB_ID = 'org.stremio.watchhub';
const WATCHHUB_HOST = 'watchhub.strem.io';

/** Ids conhecidos de addons de legenda da propria Stremio. */
const SUBTITLE_IDS = new Set([
  'org.stremio.opensubtitlesv3',
  'org.stremio.opensubtitles',
  'org.stremio.opensubtitlesv2',
  'org.stremio.subscene'
]);

/** Hosts usados por esses addons. */
const SUBTITLE_HOSTS = [
  'opensubtitles-v3.strem.io',
  'opensubtitles.strem.io',
  'opensubtitles-v2.strem.io',
  'subscene.strem.io'
];

export function removeSubtitlesEnabled() {
  const raw = String(process.env.REMOVE_SUBTITLES ?? '').trim().toLowerCase();
  return !['false', '0', 'off', 'nao', 'não'].includes(raw);
}

function hostOf(addon) {
  const url = addon?.transportUrl || addon?.url || '';
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

function manifestId(addon) {
  const id = addon?.manifest?.id;
  return typeof id === 'string' ? id : '';
}

/** Addons que a Stremio entrega com o nome de "subtitles" como unico recurso. */
function onlyProvidesSubtitles(addon) {
  const resources = addon?.manifest?.resources;
  if (!Array.isArray(resources) || resources.length === 0) return false;
  const names = resources
    .map((item) => (typeof item === 'string' ? item : item?.name))
    .filter((name) => typeof name === 'string');
  if (names.length === 0) return false;
  return names.every((name) => name === 'subtitles');
}

/**
 * Diz por que um addon deve sair da conta.
 * @returns {'watchhub'|'subtitles'|null}
 */
export function removalReason(addon) {
  const id = manifestId(addon);
  const host = hostOf(addon);

  if (id === WATCHHUB_ID || host === WATCHHUB_HOST) return 'watchhub';

  if (!removeSubtitlesEnabled()) return null;

  if (SUBTITLE_IDS.has(id)) return 'subtitles';
  if (host && SUBTITLE_HOSTS.includes(host)) return 'subtitles';
  if (id.toLowerCase().includes('opensubtitles')) return 'subtitles';

  // Rede de seguranca: addon oficial que so entrega legenda.
  const official = Boolean(addon?.flags?.official);
  if (official && onlyProvidesSubtitles(addon)) return 'subtitles';

  return null;
}

/** Nome legivel para o relatorio que aparece no painel. */
export function removalLabel(addon, reason) {
  const name = addon?.manifest?.name;
  if (typeof name === 'string' && name.trim()) return name.trim();
  return reason === 'watchhub' ? 'WatchHub' : 'Addon de legendas';
}
