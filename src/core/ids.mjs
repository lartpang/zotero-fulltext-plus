// Identifier extraction and URL rewriting (also used by W2). DESIGN.md §5.1.6.
// Pure ECMAScript + URL: no host objects.

/** DOI prefix -> hosts that serve the version of record. Extend freely. */
export const DOI_PREFIX_HOSTS = Object.freeze({
  '10.18653': ['aclanthology.org'],
  '10.48550': ['arxiv.org'],            // only counted for preprint items, see officialHostsFor
  '10.1609': ['ojs.aaai.org', 'aaai.org'],
  '10.1145': ['dl.acm.org'],
  '10.1007': ['link.springer.com'],
  '10.1109': ['ieeexplore.ieee.org'],
  '10.1016': ['www.sciencedirect.com', 'pdf.sciencedirectassets.com'],
  '10.1140': ['epjdatascience.springeropen.com', 'link.springer.com'],
  '10.24963': ['www.ijcai.org', 'ijcai.org'],
  '10.1177': ['journals.sagepub.com'],
  '10.3390': ['www.mdpi.com'],
  '10.14778': ['www.vldb.org', 'vldb.org'],
  '10.7717': ['peerj.com'],
  '10.21437': ['www.isca-archive.org'],
  '10.5281': ['zenodo.org'],
});

const DOI_RE = /10\.\d{4,9}\/[^\s"']*[^\s"'.,;:]/;
const DOI_RE_G = /10\.\d{4,9}\/[^\s"'<>]*[^\s"'<>.,;:]/g;

function stripUnbalanced(doi) {
  let d = doi;
  for (;;) {
    const last = d[d.length - 1];
    if (last === ')' && (d.match(/\(/g) || []).length < (d.match(/\)/g) || []).length) d = d.slice(0, -1);
    else if (last === ']' && (d.match(/\[/g) || []).length < (d.match(/\]/g) || []).length) d = d.slice(0, -1);
    else if (last === '}' && (d.match(/\{/g) || []).length < (d.match(/\}/g) || []).length) d = d.slice(0, -1);
    else break;
  }
  return d.replace(/[.,;:]+$/, '');
}

/**
 * Extracts a DOI from 'https://doi.org/10.X/Y', 'DOI: 10.X/Y', ... Returns it lower-cased, or null.
 * @param {string} s
 * @returns {string|null}
 */
export function cleanDOI(s) {
  if (s === undefined || s === null) return null;
  let t = String(s).trim();
  if (!t) return null;
  if (/%[0-9a-f]{2}/i.test(t)) {
    try { t = decodeURIComponent(t); } catch (_e) { /* keep as is */ }
  }
  if (/^https?:\/\//i.test(t)) t = t.replace(/[?#].*$/, '');
  const m = DOI_RE.exec(t);
  if (!m) return null;
  const doi = stripUnbalanced(m[0]);
  return doi.length > 8 ? doi.toLowerCase() : null;
}

/**
 * @param {string} text
 * @returns {string[]} distinct DOIs (lower-cased), trailing punctuation removed
 */
export function findDoisInText(text) {
  const out = [];
  const seen = new Set();
  const src = String(text || '');
  DOI_RE_G.lastIndex = 0;
  let m;
  while ((m = DOI_RE_G.exec(src)) !== null) {
    const d = stripUnbalanced(m[0]).toLowerCase();
    if (d.length > 8 && !seen.has(d)) { seen.add(d); out.push(d); }
  }
  return out;
}

// --- arXiv ------------------------------------------------------------------

const ARXIV_NEW = '(?:\\d{2}(?:0[1-9]|1[0-2])\\.\\d{4,5})';
const ARXIV_OLD = '(?:[a-z]+(?:-[a-z]+)*(?:\\.[A-Za-z]{2})?\\/\\d{7})';
const ARXIV_ID = `(${ARXIV_NEW}|${ARXIV_OLD})(?:v\\d+)?(?![\\d])`;
const ARXIV_URL_RE = new RegExp(`arxiv\\.org\\/(?:abs|pdf|html|format|src)\\/${ARXIV_ID}`, 'i');
const ARXIV_PREFIX_RE = new RegExp(`arxiv\\s*[:.]?\\s*${ARXIV_ID}`, 'i');
const ARXIV_PREFIX_RE_G = new RegExp(`arxiv\\s*[:.]\\s*${ARXIV_ID}`, 'gi');
const ARXIV_URL_RE_G = new RegExp(`arxiv\\.org\\/(?:abs|pdf|html|format|src)\\/${ARXIV_ID}`, 'gi');
const ARXIV_BARE_RE = new RegExp(`^\\s*${ARXIV_ID}\\s*$`, 'i');

function canonArxiv(id) {
  return id.replace(/v\d+$/i, '');
}

/**
 * @param {string} s  URL, 'arXiv:ID', 'ID' or an arXiv DOI
 * @returns {string|null} id without version, e.g. '2503.05731' or 'cs/0601001'
 */
export function extractArxivId(s) {
  if (s === undefined || s === null) return null;
  const t = String(s);
  let m = ARXIV_URL_RE.exec(t);
  if (m) return canonArxiv(m[1]);
  m = ARXIV_PREFIX_RE.exec(t);
  if (m) return canonArxiv(m[1]);
  m = ARXIV_BARE_RE.exec(t);
  if (m) return canonArxiv(m[1]);
  return null;
}

/**
 * @param {string} text
 * @returns {string[]} distinct arXiv ids found as 'arXiv:ID' or arxiv.org links
 */
export function findArxivIdsInText(text) {
  const src = String(text || '');
  const found = [];
  for (const re of [ARXIV_PREFIX_RE_G, ARXIV_URL_RE_G]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      found.push({ at: m.index, id: canonArxiv(m[1]) });
    }
  }
  found.sort((a, b) => a.at - b.at);
  const out = [];
  for (const f of found) if (!out.includes(f.id)) out.push(f.id);
  return out;
}

// --- ACL Anthology ------------------------------------------------------------

const ACL_NEW_RE = /^(\d{4}\.[a-z0-9]+(?:-[a-z0-9]+)*\.\d+)(?:v\d+)?$/i;
const ACL_OLD_RE = /^([A-Za-z]\d{2}-\d{4})(?:v\d+)?$/;

function aclIdFromToken(tok) {
  let t = String(tok).trim().replace(/\.(pdf|bib|xml|txt|json|ris|endf|html?)$/i, '');
  let m = ACL_NEW_RE.exec(t);
  if (m) return m[1].toLowerCase();
  m = ACL_OLD_RE.exec(t);
  if (m) return m[1].toUpperCase();
  return null;
}

/**
 * @param {string} s  DOI (10.18653/...), aclanthology.org / aclweb.org URL, or a bare ACL id
 * @returns {string|null} e.g. 'W16-5618' or '2025.findings-emnlp.1296'
 */
export function extractAclId(s) {
  if (s === undefined || s === null) return null;
  const t = String(s).trim();
  if (!t) return null;
  const doiM = /10\.18653\/(?:v\d+\/)?([^\s"'<>?#]+)/i.exec(t);
  if (doiM) {
    const id = aclIdFromToken(doiM[1]);
    if (id) return id;
  }
  let url = null;
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : 'https://' + t); } catch (_e) { url = null; }
  if (url && /^(?:www\.)?(?:aclanthology\.org|aclweb\.org|anthology\.aclweb\.org)$/i.test(url.hostname)) {
    const isWeb = /aclweb\.org$/i.test(url.hostname);
    if (!isWeb || /\/anthology\b/i.test(url.pathname) || /^anthology\./i.test(url.hostname)) {
      const segs = url.pathname.split('/').filter(Boolean);
      for (let i = segs.length - 1; i >= 0; i--) {
        const id = aclIdFromToken(decodeURIComponent(segs[i]));
        if (id) return id;
      }
    }
  }
  return aclIdFromToken(t);
}

// --- items ------------------------------------------------------------------------

function extraLines(extra) {
  return String(extra || '').split(/\r?\n/);
}

function extraValue(extra, key) {
  const re = new RegExp(`^\\s*${key}\\s*:\\s*(.+?)\\s*$`, 'i');
  for (const line of extraLines(extra)) {
    const m = re.exec(line);
    if (m) return m[1];
  }
  return null;
}

/**
 * @param {import('./types.mjs').ItemSnapshot} item
 * @returns {import('./types.mjs').ItemIdentifiers}
 */
export function extractIdentifiers(item) {
  const it = item || {};
  // DOI
  let doi = cleanDOI(it.DOI);
  if (!doi) {
    const ev = extraValue(it.extra, 'DOI');
    if (ev) doi = cleanDOI(ev);
  }
  if (!doi && it.url && /^https?:\/\/(?:dx\.)?doi\.org\//i.test(String(it.url).trim())) doi = cleanDOI(it.url);
  const doiPrefix = doi ? doi.slice(0, doi.indexOf('/')) : null;
  const doiIsArxiv = !!doi && /^10\.48550\/arxiv\./i.test(doi);

  // arXiv
  let arxivId = null;
  const archiveID = it.archiveID ? String(it.archiveID) : '';
  if (archiveID) {
    arxivId = extractArxivId(archiveID);
    if (arxivId && !/arxiv/i.test(archiveID) && !/arxiv/i.test(String(it.repository || it.archive || ''))) arxivId = null;
  }
  if (!arxivId) {
    const ev = extraValue(it.extra, 'arXiv');
    if (ev) arxivId = extractArxivId(ev) || extractArxivId('arXiv:' + ev);
  }
  if (!arxivId && it.url && /arxiv\.org/i.test(String(it.url))) arxivId = extractArxivId(it.url);
  if (!arxivId && doiIsArxiv) arxivId = extractArxivId(doi.slice('10.48550/'.length));

  // ACL Anthology
  let aclId = null;
  if (doiPrefix === '10.18653') aclId = extractAclId(doi);
  if (!aclId && it.url) aclId = extractAclId(it.url);

  return { doi, doiPrefix, arxivId, aclId, doiIsArxiv };
}

// --- URLs ---------------------------------------------------------------------------

/**
 * @param {string} url
 * @returns {string} lower-case host name, '' when the URL is invalid
 */
export function hostOf(url) {
  try {
    return new URL(String(url).trim()).hostname.toLowerCase().replace(/\.$/, '');
  } catch (_e) {
    return '';
  }
}

/**
 * Normalises a candidate URL (https, legacy ACL links, arXiv abs pages, OpenReview forums).
 * @param {string} url
 * @returns {{ url: string, kind?: 'pdf'|'page' }}
 */
export function rewriteCandidateURL(url) {
  const raw = String(url || '').trim();
  let u;
  try { u = new URL(raw); } catch (_e) { return { url: raw }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { url: raw };
  if (u.protocol === 'http:') u.protocol = 'https:';
  const host = u.hostname.toLowerCase();

  if (/^(?:www\.)?aclweb\.org$/.test(host) || host === 'anthology.aclweb.org') {
    const id = extractAclId(u.href);
    if (id) return { url: `https://aclanthology.org/${id}.pdf`, kind: 'pdf' };
    return { url: u.href };
  }
  if (host === 'aclanthology.org' || host === 'www.aclanthology.org') {
    const id = extractAclId(u.href);
    if (id && /^\/[^/]+\/?$/.test(u.pathname) && !/\.(bib|xml|ris|endf)$/i.test(u.pathname)) {
      return { url: `https://aclanthology.org/${id}.pdf`, kind: 'pdf' };
    }
    return /\.pdf$/i.test(u.pathname) ? { url: u.href, kind: 'pdf' } : { url: u.href };
  }
  if (host === 'arxiv.org' || host === 'www.arxiv.org' || host === 'export.arxiv.org') {
    const m = new RegExp(`^\\/(?:abs|pdf)\\/${ARXIV_ID}(?:\\.pdf)?\\/?$`, 'i').exec(u.pathname);
    if (m) return { url: `https://arxiv.org/pdf/${canonArxiv(m[1])}`, kind: 'pdf' };
    return { url: u.href };
  }
  if (host === 'openreview.net' || host === 'www.openreview.net') {
    if (/^\/forum\/?$/.test(u.pathname) && u.searchParams.get('id')) {
      return { url: `https://openreview.net/pdf?id=${encodeURIComponent(u.searchParams.get('id'))}`, kind: 'pdf' };
    }
  }
  const out = { url: u.href };
  if (/\.pdf$/i.test(u.pathname)) out.kind = 'pdf';
  return out;
}

// Query parameters that identify the document and therefore survive de-duplication.
// The native finder (attachments.js:1983) keeps only 'download'; the extras avoid merging distinct documents
// that are served from one script (openreview pdf?id=, IEEE stamp.jsp?arnumber=, ...).
const KEEP_PARAMS = new Set(['download', 'id', 'arnumber', 'doi', 'file', 'fileid', 'docid', 'doc_id', 'articleid', 'objid']);

/**
 * @param {string} url
 * @returns {string} comparison key: query reduced to document-identifying params (sorted), no fragment
 */
export function normalizeURLForDedupe(url) {
  let u;
  try { u = new URL(String(url).trim()); } catch (_e) { return String(url || '').trim(); }
  if (u.protocol === 'http:') u.protocol = 'https:';
  for (const k of Array.from(u.searchParams.keys())) {
    if (!KEEP_PARAMS.has(k.toLowerCase())) u.searchParams.delete(k);
  }
  u.searchParams.sort();
  u.hash = '';
  return u.href;
}

// Parameters that are treated as credentials / personal data when a URL is stored on a (syncable) attachment.
const CREDENTIAL_PARAMS = new Set([
  'token', 'access_token', 'auth', 'authtoken', 'signature', 'sig', 'expires', 'key-pair-id', 'policy',
  'hmac', 'hash', 'session', 'sessionid', 'sid', 'jsessionid', 'ticket', 'password', 'pwd',
  'api_key', 'apikey', 'key', 'mailto', 'email',
]);

function isCredentialParam(name) {
  const k = name.toLowerCase();
  return CREDENTIAL_PARAMS.has(k) || k.startsWith('x-amz-') || k.startsWith('x-goog-') ||
    k.includes('ezproxy') || k.includes('token') || k.includes('signature');
}

// Harmless document identifiers that may stay in a stored URL (same list as the de-duplication key, plus 'pdf').
const STORED_SAFE_PARAMS = new Set([...KEEP_PARAMS, 'pdf']);

/**
 * URL form that is safe to write into an attachment's `url` field (the field syncs to other members of a group
 * library): no fragment, no user info, credential-like query parameters removed, and the whole query dropped when
 * any remaining parameter is not a known harmless document identifier. Non-http(s) or unparseable input yields ''.
 * @param {string} url
 * @returns {string}
 */
export function sanitizeStoredURL(url) {
  let u;
  try { u = new URL(String(url == null ? '' : url).trim()); } catch (_e) { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  u.hash = '';
  u.username = '';
  u.password = '';
  for (const k of Array.from(new Set(u.searchParams.keys()))) {
    if (isCredentialParam(k)) u.searchParams.delete(k);
  }
  const rest = Array.from(u.searchParams.keys());
  if (rest.some((k) => !STORED_SAFE_PARAMS.has(k.toLowerCase()))) u.search = '';
  return u.href;
}

/**
 * @param {string} doi bare DOI
 * @returns {string} 'https://doi.org/<doi>', or '' without a DOI
 */
export function doiLinkOf(doi) {
  const d = String(doi == null ? '' : doi).trim();
  return d ? 'https://doi.org/' + d.split('/').map(encodeURIComponent).join('/') : '';
}

/**
 * Display form of one URL for a window, a copied list or the stored queue: http(s) links lose credential-like
 * parameters (sanitizeStoredURL); anything else (e.g. "source:<id>") is shown as is.
 * @param {string} url
 * @returns {string}
 */
export function displayURL(url) {
  const s = String(url == null ? '' : url).trim();
  return /^https?:\/\//i.test(s) ? sanitizeStoredURL(s) : s;
}

/**
 * Landing-page links for people to read, copy or store: the DOI link first (when the item has a DOI), then every other
 * link in its sanitized form (sanitizeStoredURL), without duplicates. `open` maps a shown link to the original
 * link it stands for; that mapping is meant for the current session only (the original may carry a signature),
 * so the DOI link opens the first original link when there is one.
 * @param {string[]} rawLinks
 * @param {string|null} [doi]
 * @returns {{ links: string[], open: Object<string,string> }}
 */
export function displayLinks(rawLinks, doi) {
  const links = [];
  const open = {};
  const add = (shown, raw) => {
    if (!shown || links.includes(shown)) return;
    links.push(shown);
    if (raw && raw !== shown) open[shown] = raw;
  };
  const raws = (rawLinks || []).filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim())).map((u) => u.trim());
  const doiLink = doiLinkOf(doi);
  if (doiLink) add(doiLink, raws[0]);
  for (const u of raws) add(sanitizeStoredURL(u), u);
  return { links, open };
}

/**
 * Value for a request's Referer header. Same origin: the full URL without fragment. Cross origin: only
 * "origin/". Nothing when either URL does not parse, is not http(s), or the request would downgrade https to http.
 * @param {string} referrerURL page the request is made from
 * @param {string} targetURL URL being requested
 * @returns {string} '' when no Referer should be sent
 */
export function refererFor(referrerURL, targetURL) {
  let r, t;
  try {
    r = new URL(String(referrerURL || '').trim());
    t = new URL(String(targetURL || '').trim());
  } catch (_e) { return ''; }
  if ((r.protocol !== 'http:' && r.protocol !== 'https:') || (t.protocol !== 'http:' && t.protocol !== 'https:')) return '';
  if (r.protocol === 'https:' && t.protocol === 'http:') return '';
  r.username = '';
  r.password = '';
  if (r.origin === t.origin) {
    r.hash = '';
    return r.href;
  }
  return r.origin + '/';
}

/**
 * Hosts that serve the version of record for this item.
 * @param {import('./types.mjs').ItemIdentifiers} ids
 * @param {import('./types.mjs').ItemSnapshot} item
 * @returns {string[]}
 */
export function officialHostsFor(ids, item) {
  const hosts = [];
  const add = (hs) => { for (const h of hs) if (!hosts.includes(h)) hosts.push(h); };
  const it = item || {};
  const isPreprint = it.itemType === 'preprint';
  if (ids && ids.doiPrefix && DOI_PREFIX_HOSTS[ids.doiPrefix]) {
    if (ids.doiPrefix !== '10.48550' || isPreprint) add(DOI_PREFIX_HOSTS[ids.doiPrefix]);
  }
  // A preprint is its own version of record only while it has no other DOI: a preprint item that carries
  // a publisher DOI (e.g. 10.18653 after publication) is a stale record and arXiv is just a copy.
  if (isPreprint && ids && (ids.doiIsArxiv || (!ids.doi && ids.arxivId))) add(['arxiv.org']);
  if (ids && ids.aclId) add(['aclanthology.org']);
  if (!ids || !ids.doi) {
    const venue = [it.proceedingsTitle, it.publicationTitle, it.conferenceName, it.series, it.extra].filter(Boolean).join(' | ');
    const urlHost = hostOf(it.url || '');
    if (urlHost === 'ceur-ws.org' || /\bCEUR\b/i.test(venue)) add(['ceur-ws.org']);
    if (/\bLREC\b|Language Resources and Evaluation Conference/i.test(venue) || urlHost === 'lrec-conf.org') add(['lrec-conf.org', 'aclanthology.org']);
    if (/\b(?:ACL|EMNLP|NAACL|EACL|AACL|COLING|CoNLL|SemEval|WOAH)\b|Association for Computational Linguistics/.test(venue) || /(?:^|\.)aclanthology\.org$/.test(urlHost)) add(['aclanthology.org']);
  }
  return hosts;
}

/** host equals one of `hosts` or is a subdomain of it ('www.' is ignored). */
export function hostMatchesAny(host, hosts) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  if (!h) return false;
  for (const x of hosts) {
    const y = String(x).toLowerCase().replace(/^www\./, '');
    if (h === y || h.endsWith('.' + y)) return true;
  }
  return false;
}

/**
 * Builds a Candidate with host filled in.
 * @param {{url: string, kind: 'pdf'|'page', sourceId: string, version?: string|null, official?: boolean, note?: string, referrer?: string, parentURL?: string}} o
 * @returns {import('./types.mjs').Candidate}
 */
export function makeCandidate(o) {
  const c = {
    url: o.url,
    kind: o.kind,
    sourceId: o.sourceId,
    host: hostOf(o.url),
    version: o.version || null,
    official: !!o.official,
  };
  if (o.note) c.note = o.note;
  if (o.referrer) c.referrer = o.referrer;
  if (o.parentURL) c.parentURL = o.parentURL;
  if (o.isRepository) c.isRepository = true;
  return c;
}
