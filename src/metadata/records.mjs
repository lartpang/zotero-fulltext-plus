// Fulltext Plus — W2: parsers that turn online evidence (CSL-JSON, Crossref, OpenAlex, arXiv Atom,
// doi.org handle API) into BibRecord objects. Pure functions; no regex-on-DOM, no host objects.

/** @typedef {import('../core/types.mjs').BibRecord} BibRecord */
/** @typedef {import('../core/types.mjs').HttpResponse} HttpResponse */

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------

const first = (v) => (Array.isArray(v) ? (v.length ? first(v[0]) : '') : v == null ? '' : v);
const text = (v) => {
  const s = first(v);
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s == null ? '' : String(s);
};

/** Lower-cased DOI without resolver prefix; null when the value does not look like a DOI. */
export function normalizeDoi(v) {
  const s = text(v);
  if (!s) return null;
  const m = /(10\.\d{4,9}\/[^\s"<>]+)/i.exec(s.replace(/^doi:\s*/i, ''));
  if (!m) return null;
  return m[1].replace(/[.,;)\]]+$/, '').toLowerCase();
}

/** Last whitespace-separated word of a name (family name heuristic for "Given Family" strings). */
function lastWord(name) {
  const parts = text(name).split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

function yearFromDateParts(obj) {
  const dp = obj && obj['date-parts'];
  if (Array.isArray(dp) && Array.isArray(dp[0]) && dp[0][0] != null) {
    const y = Number(dp[0][0]);
    if (Number.isFinite(y) && y > 0) return y;
  }
  return null;
}

function cslYear(j) {
  for (const k of ['issued', 'published', 'published-print', 'published-online', 'published-other']) {
    const y = yearFromDateParts(j[k]);
    if (y) return y;
  }
  return null;
}

function decodeXml(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

// ---------------------------------------------------------------------------
// CSL-JSON (doi.org content negotiation; Crossref or DataCite)
// ---------------------------------------------------------------------------

/** @returns {BibRecord} */
export function parseCslJson(json) {
  const j = json && typeof json === 'object' ? json : {};
  const type = text(j.type);
  const authors = Array.isArray(j.author) ? j.author : [];
  const publisher = text(j.publisher);
  const event = j.event && typeof j.event === 'object' ? text(j.event.name) : text(j['event-title'] || j.event);
  /** @type {BibRecord} */
  const rec = {
    source: 'csl',
    doi: normalizeDoi(j.DOI || j.doi),
    title: text(j.title),
    type,
    containerTitle: text(j['container-title']),
    eventName: event,
    publisher,
    year: cslYear(j),
    authorsLast: authors.map((a) => text(a.family) || lastWord(a.literal || a.name)).filter(Boolean),
    url: text(j.URL),
    isbn: text(j.ISBN),
  };
  if (type === 'dataset' || type === 'software' || type === 'thesis') rec.repository = publisher;
  return rec;
}

// ---------------------------------------------------------------------------
// Crossref REST /works
// ---------------------------------------------------------------------------

const CROSSREF_TYPE = {
  'proceedings-article': 'paper-conference',
  'journal-article': 'article-journal',
  'posted-content': 'article',
  dissertation: 'thesis',
  monograph: 'book',
  'edited-book': 'book',
  'reference-book': 'book',
  book: 'book',
  'book-chapter': 'chapter',
  'book-section': 'chapter',
  'book-part': 'chapter',
  dataset: 'dataset',
  report: 'report',
};

function crossrefItem(w) {
  const type = text(w.type);
  const ev = w.event && typeof w.event === 'object' ? text(w.event.name) : text(w.event);
  const authors = Array.isArray(w.author) ? w.author : [];
  /** @type {BibRecord} */
  const rec = {
    source: 'crossref',
    doi: normalizeDoi(w.DOI),
    title: text(w.title),
    type: CROSSREF_TYPE[type] || type,
    containerTitle: text(w['container-title']),
    eventName: ev,
    publisher: text(w.publisher),
    year: cslYear(w),
    authorsLast: authors.map((a) => text(a.family) || lastWord(a.name)).filter(Boolean),
    url: text(w.URL),
    isbn: text(w.ISBN),
  };
  if (rec.type === 'dataset' || rec.type === 'thesis') rec.repository = rec.publisher;
  return rec;
}

/** @param {any} json  response of api.crossref.org/works?query... ({message:{items:[...]}}) @returns {BibRecord[]} */
export function parseCrossrefWorks(json) {
  const items = json && json.message && Array.isArray(json.message.items)
    ? json.message.items
    : Array.isArray(json && json.items) ? json.items : [];
  return items.filter((w) => w && typeof w === 'object').map(crossrefItem);
}

// ---------------------------------------------------------------------------
// OpenAlex
// ---------------------------------------------------------------------------

// OpenAlex source types that name where a work was published. 'repository' (institutional or subject
// archives such as IRIS UniTo or arXiv), 'metadata', 'ebook platform' and 'other' only say where a copy
// is held, so they must never become the container title.
const VENUE_SOURCE_TYPES = new Set(['journal', 'conference', 'book series']);

function sourceOf(loc) {
  return loc && typeof loc === 'object' && loc.source && typeof loc.source === 'object' ? loc.source : null;
}

/** The location whose source is a publication venue: the primary location first, then the others in order. */
function venueLocation(w) {
  const locs = [w.primary_location, ...(Array.isArray(w.locations) ? w.locations : [])];
  for (const loc of locs) {
    const src = sourceOf(loc);
    if (src && VENUE_SOURCE_TYPES.has(text(src.type)) && text(src.display_name)) return loc;
  }
  return null;
}

function openAlexType(w) {
  const t = text(w.type);
  const venue = sourceOf(venueLocation(w));
  const srcType = venue ? text(venue.type) : text((sourceOf(w.primary_location) || {}).type);
  switch (t) {
    case 'article':
      if (srcType === 'conference') return 'paper-conference';
      if (!venue) return 'article';
      return 'article-journal';
    case 'preprint': return 'article';
    case 'book': return 'book';
    case 'book-chapter': case 'chapter': return 'chapter';
    case 'dataset': return 'dataset';
    case 'dissertation': return 'thesis';
    case 'review': case 'editorial': case 'letter': return 'article-journal';
    case 'report': return 'report';
    default: return t;
  }
}

/** @returns {BibRecord} */
export function parseOpenAlexWork(json) {
  const w = json && typeof json === 'object' ? json : {};
  const loc = w.primary_location && typeof w.primary_location === 'object' ? w.primary_location : null;
  const src = sourceOf(loc);
  const venue = sourceOf(venueLocation(w));
  const authorships = Array.isArray(w.authorships) ? w.authorships : [];
  /** @type {BibRecord} */
  const rec = {
    source: 'openalex',
    doi: normalizeDoi(w.doi),
    title: text(w.title || w.display_name),
    type: openAlexType(w),
    // only a real venue (journal / conference / book series) counts as the container; an archive copy does not
    containerTitle: venue ? text(venue.display_name) : '',
    eventName: '',
    publisher: venue ? text(venue.host_organization_name) : '',
    year: Number.isFinite(Number(w.publication_year)) && Number(w.publication_year) > 0 ? Number(w.publication_year) : null,
    authorsLast: authorships.map((a) => lastWord(a && a.author && a.author.display_name)).filter(Boolean),
    url: loc ? text(loc.landing_page_url) : '',
  };
  if (src && text(src.type) === 'repository') rec.repository = text(src.display_name);
  return rec;
}

/** @returns {BibRecord[]} */
export function parseOpenAlexSearch(json) {
  const results = json && Array.isArray(json.results) ? json.results : [];
  return results.filter((w) => w && typeof w === 'object').map(parseOpenAlexWork);
}

// ---------------------------------------------------------------------------
// arXiv Atom
// ---------------------------------------------------------------------------

function tagText(entry, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = re.exec(entry);
  return m ? decodeXml(m[1]).replace(/\s+/g, ' ').trim() : '';
}

/**
 * Parse an export.arxiv.org/api/query Atom feed (regex based, no DOMParser).
 * @param {string} xml
 * @returns {Map<string, BibRecord>}  arXiv id (no version) -> record. `doi` is the <arxiv:doi> (null when absent)
 */
export function parseArxivAtom(xml) {
  const out = new Map();
  const entries = String(xml || '').match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  for (const entry of entries) {
    const idUrl = tagText(entry, 'id');
    if (!idUrl || /\/api\/errors/i.test(idUrl)) continue;
    const m = /arxiv\.org\/abs\/(.+?)(?:v\d+)?$/i.exec(idUrl);
    if (!m) continue;
    const id = m[1];
    const authors = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/gi)].map((a) => lastWord(decodeXml(a[1])));
    const py = /<published>\s*(\d{4})/i.exec(entry);
    const jr = tagText(entry, 'arxiv:journal_ref');
    /** @type {BibRecord} */
    const rec = {
      source: 'arxiv',
      doi: normalizeDoi(tagText(entry, 'arxiv:doi')),
      title: tagText(entry, 'title'),
      type: 'article',
      containerTitle: '',
      eventName: '',
      publisher: 'arXiv',
      year: py ? Number(py[1]) : null,
      authorsLast: authors.filter(Boolean),
      url: `https://arxiv.org/abs/${id}`,
      repository: 'arXiv',
    };
    if (jr) rec.journalRef = jr;
    out.set(id, rec);
  }
  return out;
}

// ---------------------------------------------------------------------------
// doi.org handle API
// ---------------------------------------------------------------------------

/**
 * https://doi.org/api/handles/<doi>: responseCode 1 -> the handle exists; HTTP 404 or 100 -> it does not;
 * anything else (network trouble, throttling, odd codes) -> null (unknown).
 * @param {HttpResponse} resp
 * @returns {boolean|null}
 */
export function parseDoiHandle(resp) {
  if (!resp || typeof resp !== 'object') return null;
  if (resp.status === 404) return false;
  let body = resp.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  const rc = body && typeof body === 'object' ? body.responseCode : undefined;
  if (rc === 1) return true;
  if (rc === 100) return false;
  return null;
}
