// ACL Anthology id -> https://aclanthology.org/<id>.pdf. DESIGN.md §5.1.9.

import { SOURCE_ID, VERSION } from '../types.mjs';
import { makeCandidate } from '../ids.mjs';

export const aclSource = {
  id: SOURCE_ID.ACL,
  plan(ctx) {
    const id = ctx.ids.aclId;
    if (!id) return {};
    return {
      candidates: [makeCandidate({
        url: `https://aclanthology.org/${id}.pdf`,
        kind: 'pdf',
        sourceId: SOURCE_ID.ACL,
        version: VERSION.PUBLISHED,
        official: true,
      })],
    };
  },
};
