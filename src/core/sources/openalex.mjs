// OpenAlex: DOI lookup, or title search when there is no DOI. DESIGN.md §5.1.9.

import { SOURCE_ID, VERSION } from '../types.mjs';
import { makeCandidate } from '../ids.mjs';
import { titleSimilarity } from '../text.mjs';
import { userAgentFor } from '../settings.mjs';

const SELECT = 'id,doi,title,publication_year,best_oa_location,locations';

// With an API key only the key is sent (as `api_key=` in the URL, which Zotero's own HTTP log strips). Otherwise the
// contact address goes into the polite-pool User-Agent header, never into the URL: Zotero writes request URLs to its
// debug output.
function authParams(settings) {
  return settings.openalexApiKey ? `&api_key=${encodeURIComponent(settings.openalexApiKey)}` : '';
}

function headersFor(settings) {
  return { 'User-Agent': userAgentFor(settings, !settings.openalexApiKey) };
}

function yearOf(item) {
  const m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(String((item && item.date) || ''));
  return m ? Number(m[1]) : null;
}

function locationCandidates(work) {
  const out = [];
  const locs = [];
  if (work.best_oa_location) locs.push(work.best_oa_location);
  for (const l of work.locations || []) locs.push(l);
  for (const loc of locs) {
    if (!loc) continue;
    const isRepo = !!(loc.source && loc.source.type === 'repository');
    let version = loc.version || null;
    if (!version && loc.is_published === true) version = VERSION.PUBLISHED;
    const base = { sourceId: SOURCE_ID.OPENALEX, version, isRepository: isRepo, note: isRepo ? 'OpenAlex: repository' : 'OpenAlex' };
    if (loc.pdf_url) out.push(makeCandidate({ ...base, url: loc.pdf_url, kind: 'pdf' }));
    if (loc.landing_page_url) out.push(makeCandidate({ ...base, url: loc.landing_page_url, kind: 'page' }));
  }
  return out;
}

export const openalexSource = {
  id: SOURCE_ID.OPENALEX,
  plan(ctx) {
    const { item, ids, settings } = ctx;
    const auth = authParams(settings);
    if (ids.doi) {
      return {
        requests: [{
          method: 'GET',
          url: `https://api.openalex.org/works/doi:${encodeURI(ids.doi).replace(/#/g, '%23').replace(/\?/g, '%3F')}?select=${SELECT}${auth}`,
          headers: headersFor(settings),
          responseType: 'json',
          purpose: 'openalex-doi',
        }],
      };
    }
    const title = String(item.title || '').trim();
    if (!title) return {};
    return {
      requests: [{
        method: 'GET',
        url: `https://api.openalex.org/works?search=${encodeURIComponent(title)}&per-page=5&select=${SELECT}${auth}`,
        headers: headersFor(settings),
        responseType: 'json',
        purpose: 'openalex-title',
      }],
    };
  },
  parse(ctx, responses) {
    const r = responses[0];
    if (!r || typeof r.status !== 'number' || r.status < 200 || r.status >= 300 || !r.body || typeof r.body !== 'object') return [];
    const { item, ids } = ctx;
    if (ids.doi) {
      return Array.isArray(r.body.results) ? [] : locationCandidates(r.body);
    }
    const itemYear = yearOf(item);
    const out = [];
    for (const w of Array.isArray(r.body.results) ? r.body.results : []) {
      if (titleSimilarity(w.title || '', item.title || '') < 0.93) continue;
      if (itemYear !== null && typeof w.publication_year === 'number' && Math.abs(w.publication_year - itemYear) > 1) continue;
      out.push(...locationCandidates(w));
    }
    return out;
  },
};
