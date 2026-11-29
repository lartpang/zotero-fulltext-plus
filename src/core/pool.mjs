// Bounded-concurrency task pool with failure isolation. DESIGN.md §5.1.3.

import { FtpError, ERROR_CODE, isFtpError } from './types.mjs';
import { NEVER } from './cancel.mjs';

/**
 * @template T
 * @param {Array<(signal: import('./types.mjs').CancelSignal) => Promise<T>>} tasks
 * @param {{ concurrency: number, signal?: import('./types.mjs').CancelSignal,
 *           onStart?(index: number): void,
 *           onSettled?(index: number, r: {ok: true, value: T}|{ok: false, error: any}): void|Promise<void> }} opts
 * @returns {Promise<Array<{ok: true, value: T}|{ok: false, error: any}>>}
 *
 * Results are in input order. After `signal` aborts no new task starts; every task that has not
 * started is settled immediately as `{ok:false, error: FtpError('cancelled')}` (onSettled is called
 * for those too, onStart is not). The slot of a task stays occupied until its onSettled promise
 * resolves (used for one-by-one imports). If onSettled throws, that result becomes a failure.
 */
export async function runPool(tasks, opts) {
  const { concurrency, signal, onStart, onSettled } = opts || {};
  const sig = signal || NEVER;
  const n = tasks.length;
  const results = new Array(n);
  const limit = Math.max(1, Math.floor(Number(concurrency)) || 1);
  let next = 0;
  const pending = [];

  const cancelError = () => (isFtpError(sig.reason, ERROR_CODE.CANCELLED) ? sig.reason : new FtpError(ERROR_CODE.CANCELLED, 'cancelled'));

  async function settle(i, r) {
    results[i] = r;
    if (onSettled) {
      try { await onSettled(i, r); } catch (error) { results[i] = { ok: false, error }; }
    }
  }

  async function worker() {
    while (next < n) {
      const i = next++;
      if (sig.aborted) {
        await settle(i, { ok: false, error: cancelError() });
        continue;
      }
      if (onStart) {
        try { onStart(i); } catch (_e) { /* ignore observer errors */ }
      }
      let r;
      try {
        r = { ok: true, value: await tasks[i](sig) };
      } catch (error) {
        r = { ok: false, error };
      }
      await settle(i, r);
    }
  }

  const unsub = sig.onAbort(() => {
    const start = next;
    next = n;
    for (let i = start; i < n; i++) pending.push(settle(i, { ok: false, error: cancelError() }));
  });

  const workers = [];
  for (let k = 0; k < Math.min(limit, n); k++) workers.push(worker());
  await Promise.all(workers);
  unsub();
  await Promise.all(pending);
  return results;
}
