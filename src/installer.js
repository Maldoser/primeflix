import {
  getAddonCollection,
  setAddonCollection,
  fetchManifest
} from './stremio.js';
import { removalReason, removalLabel } from './cleanup.js';

/** Valida os manifests escolhidos antes de mostrar o resumo. */
export async function probeAddons(addonDefs) {
  const results = await Promise.all(
    addonDefs.map(async (addon) => {
      try {
        await fetchManifest(addon.manifestUrl);
        return {
          key: addon.key,
          title: addon.title,
          tagline: addon.tagline,
          manifestUrl: addon.manifestUrl,
          ok: true
        };
      } catch (error) {
        console.error('[preview]', addon.key, error?.message || error);
        return {
          key: addon.key,
          title: addon.title,
          tagline: addon.tagline,
          manifestUrl: addon.manifestUrl,
          ok: false
        };
      }
    })
  );

  return results;
}

/** Instala os addons validados na conta, sem duplicar o que ja existe. */
export async function installAddons(authKey, probedAddons) {
  const collection = await getAddonCollection(authKey);
  const removed = [];
  const addons = collection.addons.filter((addon) => {
    const reason = removalReason(addon);
    if (!reason) return true;
    removed.push({
      key: reason,
      title: removalLabel(addon, reason)
    });
    return false;
  });
  const knownIds = new Set(
    addons
      .map((addon) => addon?.manifest?.id)
      .filter((id) => typeof id === 'string')
  );

  const added = [];
  const skipped = [];
  const failed = [];

  for (const item of probedAddons) {
    if (!item.ok) {
      failed.push({ key: item.key, title: item.title });
      continue;
    }

    try {
      const manifest = await fetchManifest(item.manifestUrl);
      if (knownIds.has(manifest.id)) {
        skipped.push({ key: item.key, title: item.title });
        continue;
      }
      addons.push({
        transportUrl: item.manifestUrl,
        transportName: 'http',
        manifest,
        flags: { official: false, protected: false }
      });
      knownIds.add(manifest.id);
      added.push({ key: item.key, title: item.title });
    } catch (error) {
      console.error('[install]', item.key, error?.message || error);
      failed.push({ key: item.key, title: item.title });
    }
  }

  if (added.length > 0 || removed.length > 0) {
    await setAddonCollection(authKey, addons);
  }

  return { added, skipped, failed, removed, total: addons.length };
}
