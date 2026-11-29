// Fulltext Plus — W2: which online evidence is needed for which item (planning), and how responses are
// folded back into per-item Evidence objects (merging). Pure: requests are only *described* here (RequestDescriptor);
// W3 executes them through the HttpAdapter.

import { getExtraValue } from './extra.mjs';
import { userAgentFor } from '../core/settings.mjs';
import {
  parseCslJson, parseCrossrefWorks, parseOpenAlexSearch, parseArxivAtom, parseDoiHandle,
} from './records.mjs';
import {
  str, firstAuthorLast, isRegularItem, detectDoiProblem, findReplacementHit, findPublishedCandidate, hasOwnDoi,
} from './rules/util.mjs';

/** @typedef {import('../core/types.mjs').ItemSnapshot} ItemSnapshot */
/** @typedef {import('../core/types.mjs').EvidenceRequest} EvidenceRequest */
/** @typedef {import('../core/types.mjs').Evidence} Evidence */

/** Item types that can carry a DOI and are worth a bibliographic title search. */
export const TITLE_SEARCH_TYPES = Object.freeze([
  'journalArticle', 'conferencePaper', 'preprint', 'book', 'bookSection', 'document', 'report', 'thesis',
]);

/** evidence kind -> rule ids that consume it (a request is skipped when all of them are disabled). */
export const EVIDENCE_CONSUMERS = Object.freeze({
  'doi-csl': ['doi-mismatch', 'acl-published', 'dataset', 'thesis', 'missing-venue', 'published-version'],
  'doi-handle': ['doi-mismatch'],
  'crossref-title': ['missing-doi', 'doi-mismatch', 'missing-venue', 'published-version'],
  'openalex-title': ['missing-doi', 'doi-mismatch', 'missing-venue', 'published-version'],
  'arxiv-api': ['published-version'],
  'candidate-doi-handle': ['missing-doi', 'doi-mismatch', 'published-version'],
  'candidate-doi-csl': ['published-version'],
});

export const ARXIV_BATCH = 50;

const encodeDoi = (doi) => doi.split('/').map(encodeURIComponent).join('/');

function wanted(kind, disabled) {
  return EVIDENCE_CONSUMERS[kind].some((r) => !disabled.has(r));
}

function query(base, params) {
  const qs = new URLSearchParams();
  for (const [k, v] of params) qs.append(k, v);
  return `${base}?${qs.toString()}`;
}

function crossrefTitleRequest(item, settings) {
  const author = firstAuthorLast(item);
  const params = [
    ['query.bibliographic', `${str(item.title)} ${author}`.trim()],
    ['rows', '5'],
    ['select', 'DOI,title,type,container-title,event,published,author,ISBN,publisher'],
  ];
  return {
    kind: 'crossref-title',
    itemKeys: [item.key],
    request: {
      method: 'GET', url: query('https://api.crossref.org/works', params), responseType: 'json', purpose: 'crossref-title',
      // polite pool: the contact address goes into the User-Agent, not into the URL (Zotero logs request URLs)
      headers: { 'User-Agent': userAgentFor(settings) },
    },
  };
}

function openAlexTitleRequest(item, settings) {
  const params = [
    ['search', str(item.title)],
    ['per-page', '5'],
    // locations: the primary location may be an archive copy; the venue can be in another location
    ['select', 'id,doi,title,display_name,type,publication_year,authorships,primary_location,locations'],
  ];
  // Same rule as the find-full-text OpenAlex source: with an API key only the key is sent (in the URL, where Zotero's
  // own log strips it); otherwise the contact address goes into the polite-pool User-Agent, never into the URL
  const hasKey = !!(settings && settings.openalexApiKey);
  if (hasKey) params.push(['api_key', settings.openalexApiKey]);
  return {
    kind: 'openalex-title',
    itemKeys: [item.key],
    request: {
      method: 'GET', url: query('https://api.openalex.org/works', params), responseType: 'json', purpose: 'openalex-title',
      headers: { 'User-Agent': userAgentFor(settings, !hasKey) },
    },
  };
}

function handleRequest(kind, itemKey, doi, purpose, meta) {
  const req = {
    kind,
    itemKeys: [itemKey],
    request: { method: 'GET', url: `https://doi.org/api/handles/${encodeDoi(doi)}`, responseType: 'json', purpose },
  };
  if (meta) req.meta = meta;
  return req;
}

/**
 * Round-1 evidence requests.
 * @param {ItemSnapshot[]} items
 * @param {{settings: any, deps: {ids: any}, disabledRules?: string[]}} opts
 * @returns {EvidenceRequest[]}
 */
export function planEvidence(items, opts) {
  const { settings, deps } = opts;
  const disabled = new Set(opts.disabledRules || []);
  const out = [];
  const arxivItems = []; // {key, id}
  for (const item of items) {
    if (!isRegularItem(item)) continue;
    const ids = deps.ids.extractIdentifiers(item);
    const type = item.itemType;
    const titled = TITLE_SEARCH_TYPES.includes(type) && str(item.title);

    // DOI present (and not just an arXiv DOI): DOI record + handle
    if (ids.doi && !ids.doiIsArxiv) {
      if (wanted('doi-csl', disabled)) {
        out.push({
          kind: 'doi-csl',
          itemKeys: [item.key],
          request: {
            method: 'GET', url: `https://doi.org/${encodeDoi(ids.doi)}`,
            headers: { Accept: 'application/vnd.citationstyles.csl+json' }, responseType: 'json', purpose: 'doi-csl',
          },
        });
      }
      if (wanted('doi-handle', disabled)) out.push(handleRequest('doi-handle', item.key, ids.doi, 'doi-handle'));
    }

    // title search: no DOI, book-type items (to find the right DOI), preprints without a formal DOI (published version)
    if (titled) {
      const noDoi = !ids.doi;
      const bookWithDoi = !!ids.doi && (type === 'book' || type === 'bookSection');
      const preprintOpen = type === 'preprint' && ids.doiIsArxiv && !disabled.has('published-version');
      if (noDoi || bookWithDoi || preprintOpen) {
        if (wanted('crossref-title', disabled)) out.push(crossrefTitleRequest(item, settings));
        // OpenAlex is only used where a DOI is actually missing/wrong; preprints rely on Crossref + the arXiv record
        if ((noDoi || bookWithDoi) && wanted('openalex-title', disabled)) out.push(openAlexTitleRequest(item, settings));
      }
    }

    if ((type === 'preprint' || type === 'document') && ids.arxivId && wanted('arxiv-api', disabled)) {
      arxivItems.push({ key: item.key, id: ids.arxivId });
    }
  }

  // arXiv API: one request per <= 50 distinct ids
  for (let i = 0; i < arxivItems.length; i += ARXIV_BATCH) {
    const chunk = arxivItems.slice(i, i + ARXIV_BATCH);
    const arxivIdByKey = {};
    for (const c of chunk) arxivIdByKey[c.key] = c.id;
    const idList = [...new Set(chunk.map((c) => c.id))];
    out.push({
      kind: 'arxiv-api',
      itemKeys: chunk.map((c) => c.key),
      meta: { arxivIdByKey },
      request: {
        method: 'GET',
        url: query('https://export.arxiv.org/api/query', [['id_list', idList.join(',')], ['max_results', String(idList.length)]]),
        responseType: 'text', purpose: 'arxiv-api',
      },
    });
  }
  return out;
}

const isErrorResponse = (resp) => !resp || resp instanceof Error || resp.name === 'FtpError' || typeof resp.status !== 'number';

function evidenceFor(map, key) {
  let ev = map.get(key);
  if (!ev) { ev = {}; map.set(key, ev); }
  return ev;
}

function jsonBody(resp) {
  if (resp && typeof resp.body === 'string') {
    try { return JSON.parse(resp.body); } catch { return null; }
  }
  return resp ? resp.body : null;
}

/**
 * Fold one response into the per-item evidence map. Errors and unusable statuses leave the evidence untouched
 * (absent evidence = "not looked up"), except HTTP 404 on the DOI record which is recorded as `doiRecord: null`.
 * @param {Map<string, Evidence>} evidenceByKey
 * @param {EvidenceRequest} req
 * @param {import('../core/types.mjs').HttpResponse|Error} resp
 */
export function mergeEvidence(evidenceByKey, req, resp /* , deps */) {
  if (isErrorResponse(resp)) return;
  switch (req.kind) {
    case 'doi-csl': {
      if (resp.status === 404) {
        for (const k of req.itemKeys) evidenceFor(evidenceByKey, k).doiRecord = null;
        return;
      }
      if (resp.status !== 200) return;
      const body = jsonBody(resp);
      if (!body || typeof body !== 'object') return;
      const rec = parseCslJson(body);
      for (const k of req.itemKeys) evidenceFor(evidenceByKey, k).doiRecord = rec;
      return;
    }
    case 'doi-handle': {
      const exists = parseDoiHandle(resp);
      if (exists === null) return;
      for (const k of req.itemKeys) evidenceFor(evidenceByKey, k).doiExists = exists;
      return;
    }
    case 'crossref-title':
    case 'openalex-title': {
      if (resp.status !== 200) return;
      const body = jsonBody(resp);
      if (!body) return;
      const recs = req.kind === 'crossref-title' ? parseCrossrefWorks(body) : parseOpenAlexSearch(body);
      for (const k of req.itemKeys) {
        const ev = evidenceFor(evidenceByKey, k);
        ev.titleSearch = (ev.titleSearch || []).concat(recs);
      }
      return;
    }
    case 'arxiv-api': {
      if (resp.status !== 200 || typeof resp.body !== 'string') return;
      const map = parseArxivAtom(resp.body);
      const byKey = (req.meta && req.meta.arxivIdByKey) || {};
      for (const k of req.itemKeys) {
        const id = byKey[k];
        evidenceFor(evidenceByKey, k).arxivRecord = (id && map.get(id)) || null;
      }
      return;
    }
    case 'candidate-doi-handle': {
      const exists = parseDoiHandle(resp);
      const doi = req.meta && req.meta.doi;
      if (exists === null || !doi) return;
      for (const k of req.itemKeys) {
        const ev = evidenceFor(evidenceByKey, k);
        ev.candidateDoiExists = { ...(ev.candidateDoiExists || {}), [doi]: exists };
      }
      return;
    }
    case 'candidate-doi-csl': {
      // the formal version's own record (container title, event); a 200 also proves the DOI resolves
      const doi = req.meta && req.meta.doi;
      if (!doi) return;
      let rec;
      if (resp.status === 404) rec = null;
      else if (resp.status === 200) {
        const body = jsonBody(resp);
        if (!body || typeof body !== 'object') return;
        rec = parseCslJson(body);
      } else return;
      for (const k of req.itemKeys) {
        const ev = evidenceFor(evidenceByKey, k);
        ev.publishedRecords = { ...(ev.publishedRecords || {}), [doi]: rec };
        if (rec) ev.candidateDoiExists = { ...(ev.candidateDoiExists || {}), [doi]: true };
      }
      return;
    }
    default:
  }
}

/**
 * Round-2 requests: handle checks for the DOIs the rules might propose, so that a suggestion is only made for
 * a DOI that resolves.
 * @param {ItemSnapshot} item
 * @param {Evidence} ev
 * @param {{ids: any, text: any}} deps
 * @returns {EvidenceRequest[]}
 */
export function planFollowUp(item, ev, deps) {
  if (!ev || !deps || !deps.text || !deps.ids || !isRegularItem(item)) return [];
  const ctx = { text: deps.text, idsLib: deps.ids, ids: deps.ids.extractIdentifiers(item), evidence: ev };
  const candidates = new Set();

  if (!hasOwnDoi(item, getExtraValue) && ev.titleSearch && TITLE_SEARCH_TYPES.includes(item.itemType)) {
    const hit = findReplacementHit(item, ev, ctx, null);
    if (hit) candidates.add(hit.record.doi);
  }
  if (ctx.ids.doi && detectDoiProblem(item, ev, ctx)) {
    const hit = findReplacementHit(item, ev, ctx, ctx.ids.doi);
    if (hit) candidates.add(hit.record.doi);
  }
  const published = findPublishedCandidate(item, ev, ctx);
  if (published && (published.via === 'title-search' || published.via === 'arxiv-doi')) candidates.add(published.doi);

  const known = ev.candidateDoiExists || {};
  const out = [];
  for (const doi of candidates) {
    if (Object.prototype.hasOwnProperty.call(known, doi)) continue;
    out.push(handleRequest('candidate-doi-handle', item.key, doi, 'candidate-doi-handle', { doi }));
  }
  // A DOI that authors put on arXiv comes without a record: fetch the formal version's own metadata in the
  // same round, so the suggestion can fill the proceedings / journal title and the conference name.
  const records = ev.publishedRecords || {};
  if (published && published.via === 'arxiv-doi' && !Object.prototype.hasOwnProperty.call(records, published.doi)) {
    out.push({
      kind: 'candidate-doi-csl',
      itemKeys: [item.key],
      meta: { doi: published.doi },
      request: {
        method: 'GET', url: `https://doi.org/${encodeDoi(published.doi)}`,
        headers: { Accept: 'application/vnd.citationstyles.csl+json' }, responseType: 'json', purpose: 'candidate-doi-csl',
      },
    });
  }
  return out;
}
