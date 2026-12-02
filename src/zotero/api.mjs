// Public API for other plugins: Zotero.FulltextPlus while Fulltext Plus runs (set in main.mjs). Other plugins check
// `Zotero.FulltextPlus?.apiVersion >= 1` and fall back to Zotero's "Find Available PDF" without it.
//
//   const { results, counts } = await Zotero.FulltextPlus.findFulltext(items, { showWindow, onProgress });
//
// The same run as "Find Full Text" on these items (missing-only: items that have a PDF are skipped): parallel, with the
// sources, limits and timeouts of the Fulltext Plus settings, title check before attaching, failures to the manual
// download queue. Nothing is replaced or deleted.

import { runFind } from './findRunner.mjs';
import { ITEM_STATUS } from '../core/types.mjs';

export const API_VERSION = 1;

/** One row of a finished batch, as other plugins see it. */
export function publicResult(row) {
  return {
    itemKey: row.key,
    itemID: row.itemID ?? null,
    status: row.status, // success | not-found | needs-manual | failed | skipped | cancelled (see core/types.mjs)
    attachmentID: row.attachmentID ?? null,
    source: row.source || null,
    host: row.host || null,
    message: row.message || '',
  };
}

export function createPublicAPI({ version }) {
  return Object.freeze({
    apiVersion: API_VERSION,
    version,
    STATUS: ITEM_STATUS,
    /**
     * @param {any[]} items Zotero.Item (regular items; others are ignored)
     * @param {{ showWindow?: boolean, onProgress?: (p: { done: number, total: number, counts: object }) => void }} [options]
     * @returns {Promise<{ results: object[], counts: object }>}
     */
    async findFulltext(items, { showWindow = true, onProgress = null } = {}) {
      const batch = await runFind(items, { mode: 'missing-only', showWindow });
      if (!batch) return { results: [], counts: {} };
      const stop = onProgress
        ? batch.subscribe((s) => {
          try {
            onProgress({ done: s.finished, total: s.total, counts: s.counts });
          } catch (e) { /* the caller's problem */ }
        })
        : null;
      try {
        await batch.finished;
      } finally {
        if (stop) stop();
      }
      const snap = batch.snapshot();
      return { results: snap.rows.map(publicResult), counts: snap.counts };
    },
  });
}
