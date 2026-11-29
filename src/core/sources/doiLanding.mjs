// DOI -> doi.org landing page (the pipeline then reads citation_pdf_url from it). DESIGN.md §5.1.9.

import { SOURCE_ID, VERSION } from '../types.mjs';
import { makeCandidate } from '../ids.mjs';

export function doiURL(doi) {
  return 'https://doi.org/' + encodeURI(doi).replace(/#/g, '%23').replace(/\?/g, '%3F');
}

export const doiLandingSource = {
  id: SOURCE_ID.DOI_LANDING,
  plan(ctx) {
    const doi = ctx.ids.doi;
    if (!doi) return {};
    // A preprint DOI on a non-preprint item points at the arXiv record, not at the version of record.
    const official = !ctx.ids.doiIsArxiv || ctx.item.itemType === 'preprint';
    return {
      candidates: [makeCandidate({
        url: doiURL(doi),
        kind: 'page',
        sourceId: SOURCE_ID.DOI_LANDING,
        version: official ? VERSION.PUBLISHED : null,
        official,
      })],
    };
  },
};
