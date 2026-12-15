import { config } from './config.js';
import { addonCatalog, buildAddon, defaultConfigFor } from './catalog.js';
import { fetchManifest } from './stremio.js';
import { maybeAutoReapply } from './reapply.js';
import * as store from './db.js';

/** Addons que o site instala e que precisam de vigilancia. */
const MONITORED_KEYS = ['conteudo', 'catalogos', 'fontes', 'frost', 'adulto', 'adulto2'];

/** Falhas seguidas antes de considerar o addon realmente fora do ar. */
const FAILURES_TO_ALERT = 2;

const PROBE_TIMEOUT_MS = 12000;
/** Uma vez por hora: suficiente para saber se caiu, leve para o celular. */
export const HEALTH_INTERVAL_MS = 60 * 60 * 1000;

export function monitoredAddons() {
  return MONITORED_KEYS.filter((key) => addonCatalog[key]).map((key) => ({
    key,
    title: addonCatalog[key].title,
    url: buildAddon(key, defaultConfigFor(key)).manifestUrl
  }));
}

async function notifyTelegram(text) {
  const { botToken, chatId } = config.telegram;
  if (!botToken || !chatId) return false;
  try {
    const response = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
        signal: AbortSignal.timeout(10000)
      }
    );
    return response.ok;
  } catch (error) {
    console.error('[saude] telegram:', error?.message || error);
    return false;
  }
}

/**
 * Checa cada addon e guarda o resultado.
 * Um erro isolado nao derruba o servico: precisa falhar duas vezes seguidas
 * para o painel mostrar como fora do ar.
 */
export async function checkAddonHealth({ log = true } = {}) {
  const targets = monitoredAddons();
  const results = [];

  for (const target of targets) {
    const started = Date.now();
    try {
      const manifest = await fetchManifest(target.url, { timeout: PROBE_TIMEOUT_MS });
      const latencyMs = Date.now() - started;
      const version =
        typeof manifest?.version === 'string' && manifest.version.trim()
          ? manifest.version.trim().slice(0, 40)
          : null;
      const health = store.recordAddonHealth({
        key: target.key,
        title: target.title,
        url: target.url,
        ok: true,
        latencyMs,
        version,
        addonName: manifest?.name || null
      });
      if (health.changed && log) {
        console.log(`[saude] ${target.key} atualizado para v${version}`);
      }
      results.push({
        ...target,
        name: manifest?.name || target.title,
        ok: true,
        latencyMs,
        version: health.version,
        versionChangedAt: health.changed ? Date.now() : null,
        changed: health.changed,
        failures: health.failures,
        checkedAt: Date.now()
      });
    } catch (error) {
      const latencyMs = Date.now() - started;
      const message = error?.message || String(error);
      const health = store.recordAddonHealth({
        key: target.key,
        title: target.title,
        url: target.url,
        ok: false,
        latencyMs,
        error: message
      });
      if (log) {
        console.error(
          `[saude] ${target.key} falhou (${health.failures}x): ${message}`
        );
      }
      if (health.failures === FAILURES_TO_ALERT) {
        await notifyTelegram(
          `Prime Flix: addon "${target.title}" fora do ar ha ` +
            `${health.failures} checagens.\n${message}`
        );
      }
      results.push({
        ...target,
        ok: false,
        latencyMs,
        failures: health.failures,
        error: message,
        checkedAt: Date.now()
      });
    }
  }

  if (log) {
    const down = results.filter((item) => !item.ok);
    console.log(
      `[saude] ${results.length - down.length}/${results.length} addons ok` +
        (down.length ? ` | fora: ${down.map((item) => item.key).join(', ')}` : '')
    );
  }

  return { checkedAt: Date.now(), addons: results };
}

/** Roda na subida e a cada 1 hora. */
export function startAddonHealthMonitor() {
  const run = () =>
    checkAddonHealth()
      .then(() => maybeAutoReapply())
      .catch((error) =>
        console.error('[saude] checagem inicial:', error?.message || error)
      );

  run();

  const timer = setInterval(() => {
    run();
  }, HEALTH_INTERVAL_MS);
  timer.unref();
  return timer;
}

/** Painel: estado atual, quem esta pior primeiro. */
export function addonHealthReport() {
  const stored = store.listAddonHealth();
  const byKey = new Map(stored.map((item) => [item.key, item]));
  return monitoredAddons().map((target) => {
    const row = byKey.get(target.key);
    const failures = row?.consecutive_failures || 0;
    return {
      key: target.key,
      title: target.title,
      name: row?.addon_name || null,
      url: target.url,
      ok: Boolean(row?.ok),
      state: !row ? 'unknown' : row.ok ? 'online' : failures >= FAILURES_TO_ALERT ? 'down' : 'wobbly',
      failures,
      latencyMs: row?.latency_ms ?? null,
      version: row?.version || null,
      versionChangedAt: row?.version_changed_at || null,
      previousVersion: row?.previous_version || null,
      error: row?.error || null,
      checkedAt: row?.checked_at || null,
      lastOkAt: row?.last_ok_at || null
    };
  });
}
