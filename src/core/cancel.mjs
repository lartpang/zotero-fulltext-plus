// Cancellation primitive (self-contained: the plugin's ESM global scope has no abort controller).
// See DESIGN.md §5.1.1.

import { FtpError, ERROR_CODE } from './types.mjs';

const noop = () => {};

/**
 * @returns {{ signal: import('./types.mjs').CancelSignal, abort(reason?: any): void }}
 */
export function createCancelController() {
  let aborted = false;
  let reason;
  const listeners = new Set();
  const signal = {
    get aborted() { return aborted; },
    get reason() { return reason; },
    onAbort(fn) {
      if (aborted) {
        try { fn(reason); } catch (_e) { /* listener errors are swallowed */ }
        return noop;
      }
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    throwIfAborted() {
      if (aborted) throw reason;
    },
  };
  function abort(r) {
    if (aborted) return;
    aborted = true;
    reason = r === undefined ? new FtpError(ERROR_CODE.CANCELLED, 'cancelled') : r;
    const fns = Array.from(listeners);
    listeners.clear();
    for (const fn of fns) {
      try { fn(reason); } catch (_e) { /* swallowed */ }
    }
  }
  return { signal, abort };
}

/**
 * Child signal that aborts as soon as any parent aborts (reason is passed through).
 * @param {...(import('./types.mjs').CancelSignal|undefined)} signals
 * @returns {{ signal: import('./types.mjs').CancelSignal, abort(reason?: any): void, dispose(): void }}
 */
export function linkSignals(...signals) {
  const ctl = createCancelController();
  const unsubs = [];
  for (const parent of signals) {
    if (!parent) continue;
    if (parent.aborted) {
      ctl.abort(parent.reason);
      break;
    }
    unsubs.push(parent.onAbort((r) => ctl.abort(r)));
  }
  return {
    signal: ctl.signal,
    abort: ctl.abort,
    dispose() {
      for (const u of unsubs.splice(0)) u();
    },
  };
}

/** A signal that never aborts. */
export const NEVER = Object.freeze({
  aborted: false,
  reason: undefined,
  onAbort() { return noop; },
  throwIfAborted() {},
});
