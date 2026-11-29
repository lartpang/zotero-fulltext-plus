// Preference access for the integration layer (DESIGN §5.3, §6). Keys are used without the
// 'extensions.fulltext-plus.' prefix; values are typed according to PREF_DEFAULTS.
//   Zotero.Prefs.get(pref, true) / set(pref, value, true)  app:chrome/content/zotero/xpcom/prefs.js:248,290
// Values never leave the machine except where the user configured them (contact e-mail, OpenAlex key).

import { PREF_PREFIX, PREF_DEFAULTS } from '../core/types.mjs';
import { Zotero, getContext } from './env.mjs';

/** Name of the former boolean preference of the citation check (replaced by 'metadata.networkMode'). */
export const LEGACY_ONLINE_LOOKUP = 'metadata.onlineLookup';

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
    // The former boolean preference is no longer declared (it has no default); only an explicit `false` is carried
    // along, which resolveNetworkMode() reads as "offline" until migrateNetworkMode() has run.
    try {
      if (Zotero.Prefs.get(PREF_PREFIX + LEGACY_ONLINE_LOOKUP, true) === false) raw[LEGACY_ONLINE_LOOKUP] = false;
    } catch (e) { /* not set */ }
    return raw;
  }

  /**
   * One-time move from the boolean to the three-way preference: a user who had switched the online lookup off gets
   * 'offline', and the old preference is cleared so that choosing "ask" later is not overridden by it.
   * @returns {boolean} true when a value was migrated
   */
  function migrateNetworkMode() {
    let legacy;
    try { legacy = Zotero.Prefs.get(PREF_PREFIX + LEGACY_ONLINE_LOOKUP, true); } catch (e) { return false; }
    if (legacy === undefined || legacy === null) return false;
    if (legacy === false) {
      let current;
      try { current = Zotero.Prefs.get(PREF_PREFIX + 'metadata.networkMode', true); } catch (e) { current = undefined; }
      // an explicit choice of the new preference wins over the old one
      if (current === undefined || current === null || current === 'ask') {
        Zotero.Prefs.set(PREF_PREFIX + 'metadata.networkMode', 'offline', true);
      }
    }
    Zotero.Prefs.clear(PREF_PREFIX + LEGACY_ONLINE_LOOKUP, true);
    return legacy === false;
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

  return { readRawPrefs, writeRawPrefs, migrateNetworkMode };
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
  // pluginVersion is not a preference: it only feeds the User-Agent of Crossref / OpenAlex requests
  return normalizeSettings({ ...readRawPrefs(), pluginVersion: getContext().version }, { mode });
}

/** Remove the former boolean online-lookup preference (so an old "off" no longer reads as 'offline'). */
export function clearLegacyOnlineLookup() {
  try { Zotero.Prefs.clear(PREF_PREFIX + LEGACY_ONLINE_LOOKUP, true); } catch (e) { /* not set */ }
}

/** Move the former boolean online-lookup preference to 'metadata.networkMode' (called once at startup). */
export function migrateNetworkMode() {
  return getApi().migrateNetworkMode();
}
