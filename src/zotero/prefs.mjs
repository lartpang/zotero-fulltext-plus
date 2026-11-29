// Preference access for the integration layer (DESIGN §5.3, §6). Keys are used without the
// 'extensions.fulltext-plus.' prefix; values are typed according to PREF_DEFAULTS.
//   Zotero.Prefs.get(pref, true) / set(pref, value, true)  app:chrome/content/zotero/xpcom/prefs.js:248,290
// Values never leave the machine except where the user configured them (contact e-mail, OpenAlex key).

import { PREF_PREFIX, PREF_DEFAULTS } from '../core/types.mjs';
import { Zotero } from './env.mjs';

/**
 * @param {{ Zotero: any }} deps
 */
export function createPrefsApi({ Zotero }) {
  function readRawPrefs() {
    const raw = {};
    for (const [key, def] of Object.entries(PREF_DEFAULTS)) {
      let value;
      try {
        value = Zotero.Prefs.get(PREF_PREFIX + key, true);
      } catch (e) {
        value = undefined;
      }
      raw[key] = value === undefined || value === null || typeof value !== typeof def ? def : value;
    }
    return raw;
  }

  function writeRawPrefs(raw) {
    for (const [key, def] of Object.entries(PREF_DEFAULTS)) {
      if (!(key in raw)) continue;
      let value = raw[key];
      if (typeof def === 'number') value = Math.round(Number(value));
      else if (typeof def === 'boolean') value = !!value;
      else value = String(value);
      if (typeof def === 'number' && !Number.isFinite(value)) continue;
      Zotero.Prefs.set(PREF_PREFIX + key, value, true);
    }
  }

  return { readRawPrefs, writeRawPrefs };
}

let api = null;
function getApi() {
  if (!api) api = createPrefsApi({ Zotero });
  return api;
}

export function readRawPrefs() {
  return getApi().readRawPrefs();
}

export function writeRawPrefs(raw) {
  return getApi().writeRawPrefs(raw);
}

/**
 * Parsed FindSettings for a run. (core/settings.mjs is loaded on demand so that this module stays free of
 * W1 imports for Node tests.)
 * @param {'missing-only'|'replace-with-official'} [mode]
 * @returns {Promise<import('../core/types.mjs').FindSettings>}
 */
export async function getSettings(mode = 'missing-only') {
  const { normalizeSettings } = await import('../core/settings.mjs');
  return normalizeSettings(readRawPrefs(), { mode });
}
