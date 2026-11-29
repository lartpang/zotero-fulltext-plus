// Preference normalisation. DESIGN.md §5.1.10.

import { DEFAULT_SOURCES, DEFAULT_HOST_RULES, PREF_DEFAULTS } from './types.mjs';

const MAX_CONCURRENCY = 64;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 10 * 60 * 1000;

function toNumber(v, dflt) {
  if (typeof v === 'boolean' || v === null || v === undefined || v === '') return dflt;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : dflt;
}

function toInt(v, dflt, min, max) {
  const n = Math.round(toNumber(v, dflt));
  return Math.min(max, Math.max(min, n));
}

function toBool(v, dflt) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === '1' || s === 'yes') return true;
    if (s === 'false' || s === '0' || s === 'no') return false;
  }
  return dflt;
}

function parseJSON(v) {
  if (v && typeof v === 'object') return v;
  if (typeof v !== 'string') return undefined;
  try { return JSON.parse(v); } catch (_e) { return undefined; }
}

function normalizeSources(v) {
  const parsed = parseJSON(v);
  const byId = new Map();
  if (Array.isArray(parsed)) {
    for (const e of parsed) {
      if (!e || typeof e.id !== 'string') continue;
      const dflt = DEFAULT_SOURCES.find((d) => d.id === e.id);
      if (!dflt || byId.has(e.id)) continue; // unknown ids are dropped, first entry wins
      byId.set(e.id, {
        id: e.id,
        enabled: toBool(e.enabled, dflt.enabled),
        priority: toNumber(e.priority, dflt.priority),
      });
    }
  }
  for (const d of DEFAULT_SOURCES) {
    if (!byId.has(d.id)) byId.set(d.id, { id: d.id, enabled: d.enabled, priority: d.priority });
  }
  return Array.from(byId.values()).sort((a, b) => a.priority - b.priority);
}

function normalizeHostRules(v) {
  const parsed = parseJSON(v);
  const out = {};
  const source = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : DEFAULT_HOST_RULES;
  for (const [host, rule] of Object.entries(source)) {
    const h = String(host).trim().toLowerCase();
    if (!h || !rule || typeof rule !== 'object') continue;
    const r = {};
    if (rule.maxConcurrent !== undefined) r.maxConcurrent = toInt(rule.maxConcurrent, 1, 1, MAX_CONCURRENCY);
    if (rule.minIntervalMs !== undefined) r.minIntervalMs = toInt(rule.minIntervalMs, 0, 0, MAX_TIMEOUT_MS);
    out[h] = r;
  }
  return out;
}

function str(v, dflt) {
  return typeof v === 'string' ? v.trim() : dflt;
}

/**
 * User-Agent for the requests to services that offer a "polite pool" through the contact address (Crossref,
 * OpenAlex): `Fulltext-Plus/<version> (mailto:<address>)`. The address travels in this header, not in the URL,
 * because Zotero writes request URLs to its debug output. Without an address (or when `withEmail` is false, e.g.
 * OpenAlex with an API key) the header is only `Fulltext-Plus/<version>`; without a known version just `Fulltext-Plus`.
 * @param {{ pluginVersion?: string, contactEmail?: string }} settings
 * @param {boolean} [withEmail]
 * @returns {string}
 */
export function userAgentFor(settings, withEmail = true) {
  const s = settings || {};
  const base = s.pluginVersion ? `Fulltext-Plus/${s.pluginVersion}` : 'Fulltext-Plus';
  return withEmail && s.contactEmail ? `${base} (mailto:${s.contactEmail})` : base;
}

/**
 * What a citation-metadata check does about the network: 'ask' (the review window asks first), 'online' or 'offline'.
 * `metadata.networkMode` decides; the old boolean `metadata.onlineLookup` is only consulted while the new
 * preference is still 'ask': a user who had switched online lookup off (false, the default being true) means 'offline'.
 * @param {Object<string, any>} raw preference values keyed like PREF_DEFAULTS
 * @returns {'ask'|'online'|'offline'}
 */
export function resolveNetworkMode(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const mode = r['metadata.networkMode'];
  if (mode === 'online' || mode === 'offline') return mode;
  return r['metadata.onlineLookup'] === false ? 'offline' : 'ask';
}

/**
 * @param {Object<string, any>} raw  preference values keyed like PREF_DEFAULTS (no prefix)
 * @param {{ mode?: 'missing-only'|'replace-with-official' }} [opts]
 * @returns {import('./types.mjs').FindSettings}
 */
export function normalizeSettings(raw, opts) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const D = PREF_DEFAULTS;
  const accept = Math.min(1, Math.max(0, toNumber(r.titleAcceptPercent, D.titleAcceptPercent) / 100));
  let reject = Math.min(1, Math.max(0, toNumber(r.titleRejectPercent, D.titleRejectPercent) / 100));
  if (reject > accept) reject = accept;
  const email = str(r.contactEmail, '');
  const mode = opts && opts.mode === 'replace-with-official' ? 'replace-with-official' : 'missing-only';
  const version = str(r.pluginVersion, '');
  return {
    pluginVersion: /^[0-9A-Za-z][0-9A-Za-z._+-]{0,31}$/.test(version) ? version : '',
    sources: normalizeSources(r.sourcesJSON !== undefined ? r.sourcesJSON : D.sourcesJSON),
    useNativeTranslators: toBool(r.useNativeTranslators, D.useNativeTranslators),
    maxConcurrentItems: toInt(r.maxConcurrentItems, D.maxConcurrentItems, 1, MAX_CONCURRENCY),
    maxConcurrentRequests: toInt(r.maxConcurrentRequests, D.maxConcurrentRequests, 1, MAX_CONCURRENCY),
    perHostMaxConcurrent: toInt(r.perHostMaxConcurrent, D.perHostMaxConcurrent, 1, MAX_CONCURRENCY),
    hostRules: normalizeHostRules(r.hostRulesJSON !== undefined ? r.hostRulesJSON : D.hostRulesJSON),
    requestTimeoutMs: toInt(r.requestTimeoutMs, D.requestTimeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
    downloadTimeoutMs: toInt(r.downloadTimeoutMs, D.downloadTimeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
    itemTimeoutMs: toInt(r.itemTimeoutMs, D.itemTimeoutMs, MIN_TIMEOUT_MS, MAX_TIMEOUT_MS),
    maxCandidatesPerItem: toInt(r.maxCandidatesPerItem, D.maxCandidatesPerItem, 1, 64),
    maxPdfBytes: toInt(r.maxPdfMB, D.maxPdfMB, 1, 4096) * 1024 * 1024,
    titleAccept: accept,
    titleReject: reject,
    allowUnverifiedImport: toBool(r.allowUnverifiedImport, D.allowUnverifiedImport),
    mode,
    contactEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '',
    openalexApiKey: str(r.openalexApiKey, ''),
  };
}

/**
 * Inverse of normalizeSettings (the settings pane saves with this). `mode` is not a preference.
 * @param {import('./types.mjs').FindSettings} s
 * @returns {Object<string, any>}
 */
export function settingsToRaw(s) {
  return {
    sourcesJSON: JSON.stringify(s.sources.map((x) => ({ id: x.id, enabled: !!x.enabled, priority: x.priority }))),
    useNativeTranslators: !!s.useNativeTranslators,
    maxConcurrentItems: s.maxConcurrentItems,
    maxConcurrentRequests: s.maxConcurrentRequests,
    perHostMaxConcurrent: s.perHostMaxConcurrent,
    hostRulesJSON: JSON.stringify(s.hostRules),
    requestTimeoutMs: s.requestTimeoutMs,
    downloadTimeoutMs: s.downloadTimeoutMs,
    itemTimeoutMs: s.itemTimeoutMs,
    maxCandidatesPerItem: s.maxCandidatesPerItem,
    maxPdfMB: Math.round(s.maxPdfBytes / (1024 * 1024)),
    titleAcceptPercent: Math.round(s.titleAccept * 100),
    titleRejectPercent: Math.round(s.titleReject * 100),
    allowUnverifiedImport: !!s.allowUnverifiedImport,
    contactEmail: s.contactEmail,
    openalexApiKey: s.openalexApiKey,
  };
}
