// Unpaywall oa_locations. Needs the contact e-mail from the settings; without it no request is made
// (red line 3). DESIGN.md §5.1.9.

import { SOURCE_ID } from '../types.mjs';
import { makeCandidate } from '../ids.mjs';

export const unpaywallSource = {
  id: SOURCE_ID.UNPAYWALL,
  plan(ctx) {
    const { ids, settings } = ctx;
    if (!ids.doi || !settings.contactEmail) return {};
    return {
      requests: [{
        method: 'GET',
        url: `https://api.unpaywall.org/v2/${encodeURI(ids.doi).replace(/#/g, '%23').replace(/\?/g, '%3F')}?email=${encodeURIComponent(settings.contactEmail)}`,
        responseType: 'json',
        purpose: 'unpaywall',
      }],
    };
  },
  parse(_ctx, responses) {
    const r = responses[0];
    if (!r || typeof r.status !== 'number' || r.status < 200 || r.status >= 300 || !r.body || typeof r.body !== 'object') return [];
    const locs = [];
    if (Array.isArray(r.body.oa_locations)) locs.push(...r.body.oa_locations);
    else if (r.body.best_oa_location) locs.push(r.body.best_oa_location);
    const out = [];
    for (const loc of locs) {
      if (!loc) continue;
      const publisher = loc.host_type === 'publisher';
      const base = {
        sourceId: SOURCE_ID.UNPAYWALL,
        version: loc.version || null,
        official: publisher,
        isRepository: loc.host_type === 'repository',
        note: publisher ? 'Unpaywall: publisher' : 'Unpaywall: repository',
      };
      if (loc.url_for_pdf) out.push(makeCandidate({ ...base, url: loc.url_for_pdf, kind: 'pdf' }));
      if (loc.url_for_landing_page) out.push(makeCandidate({ ...base, url: loc.url_for_landing_page, kind: 'page' }));
    }
    return out;
  },
};
