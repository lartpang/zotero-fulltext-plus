// Observable state of running / finished batches, shared by the runners (producers) and the dialogs
// (consumers). Pure JavaScript apart from the injected clock: unit-tested in Node.

import { ITEM_STATUS } from '../core/types.mjs';

export const ROW_STATUS = Object.freeze({ QUEUED: 'queued', RUNNING: 'running' });
const FINAL_STATUSES = new Set(Object.values(ITEM_STATUS));
const EMIT_INTERVAL_MS = 120;

export function isFinalStatus(s) {
  return FINAL_STATUSES.has(s);
}

/**
 * @param {{ clock: import('../core/types.mjs').Clock, idPrefix?: string }} deps
 */
export function createBatchRegistry({ clock, idPrefix = 'batch' }) {
  const batches = [];
  let seq = 0;

  /**
   * The batch "Show last full-text result" reopens: the newest find / replace batch that has a window `io`.
   * (menus.mjs uses this too, so the menu and the pruning below can never disagree.)
   */
  function lastFindResult() {
    for (let i = batches.length - 1; i >= 0; i--) {
      const b = batches[i];
      if (b.io && (b.kind === 'find' || b.kind === 'replace')) return b;
    }
    return null;
  }

  /**
   * Drop finished batches nobody can reach any more, and release what they hold (the rejected-PDF store keeps up
   * to 300 MiB). A batch goes when ALL of these hold: it is not running, a window was opened for it and every
   * window is closed again, it is not the last find result, and it is not the newest batch (what last() returns).
   * Called when a batch is created or finishes and when one of its windows closes.
   * @returns {number} how many batches were removed
   */
  function prune() {
    const keep = lastFindResult();
    const newest = batches.length ? batches[batches.length - 1] : null;
    let removed = 0;
    for (let i = batches.length - 1; i >= 0; i--) {
      const b = batches[i];
      if (b.running || !b.windowSeen || b.openWindows > 0 || b === keep || b === newest) continue;
      batches.splice(i, 1);
      b.release();
      removed += 1;
    }
    return removed;
  }

  /**
   * @param {{ kind: string, title: string, rows: Array<{key: string, itemID?: number, title: string}>,
   *           cancel?: () => void }} opts
   */
  function create({ kind, title, rows, cancel }) {
    seq += 1;
    const id = idPrefix + '-' + seq;
    const order = [];
    const byKey = new Map();
    for (const r of rows) {
      order.push(r.key);
      byKey.set(r.key, {
        key: r.key,
        itemID: r.itemID,
        title: r.title || '',
        status: ROW_STATUS.QUEUED,
        source: '',
        host: '',
        score: null,
        elapsedMs: null,
        attempts: [],
        manualLinks: [],
        message: '',
        messageId: '',
        messageArgs: null,
        attachmentID: null,
        hasRejected: false,
        extra: null,
      });
    }

    const listeners = new Set();
    let timer = null;
    let dirty = false;
    let running = true;
    let cancelled = false;
    const startedAt = clock.now();
    let finishedAt = null;
    // Free-form progress hints for the embedded progress panel: phaseId/phaseArgs, done/total, summaryId/summaryArgs
    let meta = {};
    // windows showing this batch (counted through the io hooks set up in dialogs.mjs) and release callbacks
    let windowCount = 0;
    let windowSeen = false;
    let releasers = [];

    function snapshot() {
      const counts = { queued: 0, running: 0 };
      for (const s of FINAL_STATUSES) counts[s] = 0;
      const outRows = [];
      for (const key of order) {
        const r = byKey.get(key);
        counts[r.status] = (counts[r.status] || 0) + 1;
        outRows.push({ ...r, attempts: r.attempts.slice(), manualLinks: r.manualLinks.slice() });
      }
      const total = order.length;
      const finished = total - counts.queued - counts.running;
      return {
        id, kind, title, total, finished, counts,
        running: counts.running, queued: counts.queued,
        isRunning: running, cancelled, startedAt, finishedAt,
        meta: { ...meta },
        rows: outRows,
      };
    }

    function flush() {
      if (timer !== null) { clock.clearTimeout(timer); timer = null; }
      dirty = false;
      const snap = snapshot();
      for (const fn of Array.from(listeners)) {
        try { fn(snap); } catch (e) { /* a broken listener (closed window) must not stop the batch */ }
      }
    }

    function schedule() {
      dirty = true;
      if (timer !== null) return;
      timer = clock.setTimeout(() => { timer = null; if (dirty) flush(); }, EMIT_INTERVAL_MS);
    }

    const batch = {
      id, kind, title,
      get running() { return running; },
      get cancelled() { return cancelled; },
      keys() { return order.slice(); },
      get(key) { return byKey.get(key); },
      /** Merge `patch` into a row; unknown keys are ignored. */
      update(key, patch) {
        const row = byKey.get(key);
        if (!row) return;
        Object.assign(row, patch);
        schedule();
      },
      /** Reset rows to 'queued' (retry). */
      requeue(keys) {
        for (const key of keys) {
          const row = byKey.get(key);
          if (!row) continue;
          Object.assign(row, {
            status: ROW_STATUS.QUEUED, source: '', host: '', score: null, elapsedMs: null,
            attempts: [], manualLinks: [], message: '', messageId: '', messageArgs: null, hasRejected: false,
          });
        }
        running = true;
        cancelled = false;
        finishedAt = null;
        flush();
      },
      /** Merge progress hints (phase text, n/N, summary) shown by the progress panel; rows are untouched. */
      setMeta(patch) {
        meta = { ...meta, ...patch };
        schedule();
      },
      snapshot,
      subscribe(fn) {
        listeners.add(fn);
        try { fn(snapshot()); } catch (e) { /* ignore */ }
        return () => listeners.delete(fn);
      },
      cancel() {
        if (!running) return;
        cancelled = true;
        if (cancel) {
          try { cancel(); } catch (e) { /* ignore */ }
        }
        schedule();
      },
      setCancelHandler(fn) { cancel = fn; },
      finish() {
        running = false;
        finishedAt = clock.now();
        flush();
        prune();
      },
      get openWindows() { return windowCount; },
      get windowSeen() { return windowSeen; },
      windowOpened() {
        windowSeen = true;
        windowCount += 1;
      },
      windowClosed() {
        windowCount = Math.max(0, windowCount - 1);
        prune();
      },
      /** Register something to free when the registry drops this batch (e.g. the rejected-PDF store). */
      onRelease(fn) { releasers.push(fn); },
      release() {
        const fns = releasers;
        releasers = [];
        listeners.clear();
        for (const fn of fns) {
          try { fn(); } catch (e) { /* releasing is best effort */ }
        }
      },
    };
    batches.push(batch);
    flush();
    prune();
    return batch;
  }

  return {
    create,
    prune,
    lastFindResult,
    list: () => batches.slice(),
    last: () => (batches.length ? batches[batches.length - 1] : null),
    hasRunning: () => batches.some((b) => b.running),
    /** Cancel every running batch (menu "cancel running tasks", plugin shutdown). */
    cancelAll() {
      let n = 0;
      for (const b of batches) {
        if (b.running) { b.cancel(); n += 1; }
      }
      return n;
    },
  };
}

export const MAX_REJECTED_COUNT = 60;
export const MAX_REJECTED_BYTES = 300 * 1024 * 1024;

/**
 * Keeps the best title-mismatched PDF of each item so the user can still attach it ("Attach anyway").
 * Bounded by item count and by total bytes; once a limit is reached further PDFs are not kept (the row's
 * "Attach anyway" button stays disabled because the row has no rejected PDF).
 */
export function createRejectedStore({ maxCount = MAX_REJECTED_COUNT, maxBytes = MAX_REJECTED_BYTES } = {}) {
  const map = new Map();
  let bytes = 0;
  const sizeOf = (a) => (a && a.bytes ? a.bytes.byteLength : 0);
  return {
    /** @returns {boolean} true when the PDF was kept */
    tryAdd(key, accepted) {
      const n = sizeOf(accepted);
      if (!n) return false;
      const old = map.get(key);
      const oldN = old ? sizeOf(old) : 0;
      if (!old && map.size >= maxCount) return false;
      if (bytes - oldN + n > maxBytes) return false;
      map.set(key, accepted);
      bytes += n - oldN;
      return true;
    },
    get: (key) => map.get(key),
    has: (key) => map.has(key),
    delete(key) {
      const old = map.get(key);
      if (!old) return false;
      bytes -= sizeOf(old);
      return map.delete(key);
    },
    /** Drop every kept PDF (the batch is gone). */
    clear() {
      map.clear();
      bytes = 0;
    },
    get size() { return map.size; },
    get bytes() { return bytes; },
  };
}
