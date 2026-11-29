// ACL Anthology lookup by title through Crossref (prefix 10.18653) and dblp. DESIGN.md §5.1.9.

import { SOURCE_ID, VERSION } from '../types.mjs';
import { extractAclId, makeCandidate } from '../ids.mjs';
import { titleSimilarity } from '../text.mjs';
import { userAgentFor } from '../settings.mjs';

const ACL_VENUE = /\b(?:ACL|EMNLP|NAACL|EACL|AACL|COLING|LREC|SemEval|WOAH|TRAC|Findings|Workshop|CoNLL|CLiC-it|Anthology)\b|Association for Computational Linguistics|Computational Linguistics/i;

export function looksLikeAclItem(item) {
  const text = [item.proceedingsTitle, item.publicationTitle, item.conferenceName, item.bookTitle, item.series, item.seriesTitle, item.extra]
    .filter(Boolean).join(' | ');
  return ACL_VENUE.test(text);
}

function ok(r) {
  return r && typeof r === 'object' && typeof r.status === 'number' && r.status >= 200 && r.status < 300 && r.body && typeof r.body === 'object';
}

export const aclTitleSource = {
  id: SOURCE_ID.ACL_TITLE,
  plan(ctx) {
    const { item, ids, settings } = ctx;
    const title = String(item.title || '').trim();
    if (ids.aclId || !title || !looksLikeAclItem(item)) return {};
    const q = encodeURIComponent(title);
    return {
      requests: [
        {
          method: 'GET',
          url: `https://api.crossref.org/works?query.bibliographic=${q}&filter=prefix:10.18653&rows=5&select=DOI,title,author,issued`,
          // the contact address goes into the polite-pool User-Agent, not into the URL (Zotero logs request URLs)
          headers: { 'User-Agent': userAgentFor(settings) },
          responseType: 'json',
          purpose: 'acl-title-crossref',
        },
        {
          method: 'GET',
          url: `https://dblp.org/search/publ/api?q=${q}&format=json&h=5`,
          responseType: 'json',
          purpose: 'acl-title-dblp',
        },
      ],
    };
  },
  parse(ctx, responses) {
    const { item, settings } = ctx;
    const title = item.title || '';
    const out = [];
    const seen = new Set();
    const add = (id, via) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      out.push(makeCandidate({
        url: `https://aclanthology.org/${id}.pdf`,
        kind: 'pdf',
        sourceId: SOURCE_ID.ACL_TITLE,
        version: VERSION.PUBLISHED,
        official: true,
        note: via,
      }));
    };
    const crossref = responses[0];
    if (ok(crossref)) {
      const items = crossref.body.message && Array.isArray(crossref.body.message.items) ? crossref.body.message.items : [];
      for (const w of items) {
        const t = Array.isArray(w.title) ? w.title[0] : w.title;
        if (t && titleSimilarity(t, title) >= settings.titleAccept) add(extractAclId(w.DOI || ''), 'Crossref title search');
      }
    }
    const dblp = responses[1];
    if (ok(dblp)) {
      const result = dblp.body.result;
      let hits = result && result.hits && result.hits.hit;
      if (hits && !Array.isArray(hits)) hits = [hits];
      for (const h of hits || []) {
        const info = h && h.info;
        if (!info || !info.title || titleSimilarity(info.title, title) < settings.titleAccept) continue;
        const ees = Array.isArray(info.ee) ? info.ee : info.ee ? [info.ee] : [];
        let id = null;
        for (const ee of ees) {
          if (/aclanthology\.org|aclweb\.org/i.test(ee)) { id = extractAclId(ee); if (id) break; }
        }
        if (!id && info.doi) id = extractAclId(String(info.doi));
        add(id, 'dblp title search');
      }
    }
    return out;
  },
};
