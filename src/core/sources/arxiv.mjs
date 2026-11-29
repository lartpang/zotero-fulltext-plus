// arXiv id -> https://arxiv.org/pdf/<id>. DESIGN.md §5.1.9.

import { SOURCE_ID, VERSION } from '../types.mjs';
import { makeCandidate } from '../ids.mjs';

export const arxivSource = {
  id: SOURCE_ID.ARXIV,
  plan(ctx) {
    const id = ctx.ids.arxivId;
    if (!id) return {};
    return {
      candidates: [makeCandidate({
        url: `https://arxiv.org/pdf/${id}`,
        kind: 'pdf',
        sourceId: SOURCE_ID.ARXIV,
        version: VERSION.SUBMITTED,
        // official only for a genuine preprint record (arXiv DOI or no DOI at all), see officialHostsFor
        official: ctx.item.itemType === 'preprint' && (ctx.ids.doiIsArxiv || !ctx.ids.doi),
      })],
    };
  },
};
