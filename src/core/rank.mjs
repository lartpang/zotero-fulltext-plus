// Candidate de-duplication, tiering and ordering. DESIGN.md §5.1.9.

import { TIER, VERSION, DEFAULT_SOURCES } from './types.mjs';
import {
  rewriteCandidateURL, normalizeURLForDedupe, officialHostsFor, hostOf, hostMatchesAny,
} from './ids.mjs';

const PREPRINT_HOSTS = ['arxiv.org', 'export.arxiv.org', 'biorxiv.org', 'medrxiv.org', 'chemrxiv.org', 'preprints.org', 'osf.io', 'ssrn.com', 'techrxiv.org', 'eprint.iacr.org'];
const REPOSITORY_HOSTS = ['researchgate.net', 'academia.edu', 'core.ac.uk', 'semanticscholar.org', 'pdfs.semanticscholar.org', 'hal.science', 'hal.archives-ouvertes.fr', 'archive.org', 'citeseerx.ist.psu.edu', 'scholar.archive.org', 'europepmc.org', 'ncbi.nlm.nih.gov'];

const VERSION_BONUS = { [VERSION.PUBLISHED]: 3, [VERSION.ACCEPTED]: 2, [VERSION.SUBMITTED]: 1 };

function priorityMap(settings) {
  const m = new Map(DEFAULT_SOURCES.map((s) => [s.id, s.priority]));
  for (const s of (settings && settings.sources) || []) m.set(s.id, s.priority);
  return m;
}

function isDoiOrg(host) {
  return host === 'doi.org' || host === 'dx.doi.org' || host === 'www.doi.org';
}

function applyRewrite(c) {
  const rw = rewriteCandidateURL(c.url);
  const out = { ...c, url: rw.url, host: hostOf(rw.url) || c.host };
  if (rw.kind) out.kind = rw.kind;
  return out;
}

/**
 * Merges candidates that point at the same document (after URL normalisation). The candidate from the
 * higher-priority source (lower priority number) is kept; `official` is OR-ed; the better version is kept.
 * @param {import('./types.mjs').Candidate[]} cands
 * @param {(sourceId: string) => number} [priorityOf]
 * @returns {import('./types.mjs').Candidate[]}
 */
export function dedupeCandidates(cands, priorityOf) {
  const prio = priorityOf || ((id) => { const d = DEFAULT_SOURCES.find((s) => s.id === id); return d ? d.priority : 1000; });
  const byKey = new Map();
  const order = [];
  for (const c0 of cands) {
    const c = applyRewrite(c0);
    const key = normalizeURLForDedupe(c.url);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, c);
      order.push(key);
      continue;
    }
    const [winner, loser] = prio(c.sourceId) < prio(prev.sourceId) ? [c, prev] : [prev, c];
    const keep = { ...winner };
    keep.official = !!(prev.official || c.official);
    if ((VERSION_BONUS[loser.version] || 0) > (VERSION_BONUS[keep.version] || 0)) keep.version = loser.version;
    if (prev.kind === 'pdf' || c.kind === 'pdf') keep.kind = 'pdf';
    if (!keep.note && loser.note) keep.note = loser.note;
    if (prev.isRepository && c.isRepository) keep.isRepository = true; else delete keep.isRepository;
    byKey.set(key, keep);
  }
  return order.map((k) => byKey.get(k));
}

function tierOf(c, official) {
  if (official) return c.kind === 'pdf' ? TIER.OFFICIAL_PDF : TIER.OFFICIAL_PAGE;
  if (c.version === VERSION.PUBLISHED) return TIER.OTHER_PUBLISHED;
  if (hostMatchesAny(c.host, PREPRINT_HOSTS)) return TIER.PREPRINT_OR_ACCEPTED;
  if (c.isRepository || c.version === VERSION.SUBMITTED || hostMatchesAny(c.host, REPOSITORY_HOSTS)) return TIER.REPOSITORY;
  if (c.version === VERSION.ACCEPTED) return TIER.PREPRINT_OR_ACCEPTED;
  return TIER.UNKNOWN;
}

/**
 * True when `host` serves the version of record for this item (or is a doi.org resolver).
 * @param {string} host
 * @param {import('./types.mjs').ItemIdentifiers} ids
 * @param {import('./types.mjs').ItemSnapshot} item
 */
export function isOfficialHost(host, ids, item) {
  return hostMatchesAny(host, officialHostsFor(ids, item));
}

/**
 * Orders candidates: official PDFs first, then official pages, other published PDFs, preprints/accepted
 * versions, repositories, unknown. Inside a tier: source priority, pdf before page, score.
 * In 'replace-with-official' mode only tiers 0 and 1 survive.
 * @param {import('./types.mjs').ItemSnapshot} item
 * @param {import('./types.mjs').ItemIdentifiers} ids
 * @param {import('./types.mjs').Candidate[]} cands
 * @param {import('./types.mjs').FindSettings} settings
 * @returns {import('./types.mjs').Candidate[]}
 */
export function rankCandidates(item, ids, cands, settings) {
  const prio = priorityMap(settings);
  const priorityOf = (id) => (prio.has(id) ? prio.get(id) : 0);
  const officialHosts = officialHostsFor(ids, item);
  const deduped = dedupeCandidates(cands, priorityOf);
  const ranked = deduped.map((c, index) => {
    const official = !!c.official || hostMatchesAny(c.host, officialHosts) ||
      (isDoiOrg(c.host) && !(ids && ids.doiIsArxiv && item && item.itemType !== 'preprint'));
    const tier = tierOf(c, official);
    const score = (VERSION_BONUS[c.version] || 0) + (official ? 4 : 0) + (c.kind === 'pdf' ? 1 : 0);
    return { c: { ...c, official, tier, score }, index };
  });
  ranked.sort((a, b) =>
    (a.c.tier - b.c.tier) ||
    (priorityOf(a.c.sourceId) - priorityOf(b.c.sourceId)) ||
    ((a.c.kind === 'pdf' ? 0 : 1) - (b.c.kind === 'pdf' ? 0 : 1)) ||
    (b.c.score - a.c.score) ||
    (a.index - b.index));
  let out = ranked.map((r) => r.c);
  if (settings && settings.mode === 'replace-with-official') out = out.filter((c) => c.tier <= TIER.OFFICIAL_PAGE);
  return out;
}

// Stable marker the importer leaves on an attachment's URL when the accepted candidate was official
// (reached through an official landing page or host), e.g. "https://cdn.example/x.pdf#ftp-official=native-doi".
// Zotero attachments have no `extra` field; a URL fragment is never sent to a server and survives sync.
export const OFFICIAL_MARK = 'ftp-official';

/** URL with its fragment replaced by the official marker (optionally naming the source id). */
export function markOfficialURL(url, sourceId) {
  const base = String(url).split('#')[0];
  const src = sourceId && sourceId !== true ? String(sourceId).replace(/[^A-Za-z0-9_.-]/g, '') : '';
  return base + '#' + OFFICIAL_MARK + (src ? '=' + src : '');
}

/** True when the URL's fragment carries the official marker. */
export function hasOfficialMark(url) {
  if (typeof url !== 'string') return false;
  const i = url.indexOf('#');
  if (i < 0) return false;
  return url.slice(i + 1).split('&').some((p) => p === OFFICIAL_MARK || p.startsWith(OFFICIAL_MARK + '='));
}

/**
 * True when the attachment comes from a host that serves the version of record for this item, or carries the
 * importer's official marker (the file was fetched from an official landing page but may sit on a CDN host
 * that is not in the static official-host table).
 * Attachments without a URL (imported files) are never official.
 * @param {import('./types.mjs').ItemSnapshot} item
 * @param {import('./types.mjs').ItemIdentifiers} ids
 * @param {import('./types.mjs').AttachmentSnapshot} att
 */
export function isOfficialAttachment(item, ids, att) {
  if (!att || !att.url) return false;
  if (hasOfficialMark(att.url)) return true;
  const host = hostOf(rewriteCandidateURL(att.url).url) || hostOf(att.url);
  return hostMatchesAny(host, officialHostsFor(ids, item));
}
