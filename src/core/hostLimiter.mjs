// Request-level politeness: global concurrency, per-host concurrency, per-host minimum start
// interval (hostRules). A saturated host never blocks other hosts. DESIGN.md §5.1.4.

import { NEVER } from './cancel.mjs';
import { startTimer } from './timeout.mjs';

/**
 * @param {{ maxConcurrent: number, perHostMaxConcurrent: number,
 *           hostRules?: Object<string, {maxConcurrent?: number, minIntervalMs?: number}>,
 *           clock: import('./types.mjs').Clock }} opts
 */
export function createHostLimiter(opts) {
  const { clock } = opts;
  const maxConcurrent = Math.max(1, Math.floor(opts.maxConcurrent) || 1);
  const perHostMax = Math.max(1, Math.floor(opts.perHostMaxConcurrent) || 1);
  // Longest rule host first, so that 'export.arxiv.org' wins over 'arxiv.org'.
  const rules = Object.entries(opts.hostRules || {})
    .map(([h, r]) => [h.toLowerCase(), r || {}])
    .sort((a, b) => b[0].length - a[0].length);

  /** @type {Map<string, {running: number, queued: number, nextStart: number, timer: any}>} */
  const hosts = new Map();
  /** @type {Array<any>} */
  const queue = [];
  let running = 0;
  let pumping = false;

  function resolveHost(host) {
    const h = String(host || '').toLowerCase();
    for (const [rh, rule] of rules) {
      if (h === rh || h.endsWith('.' + rh)) return { key: rh, rule };
    }
    return { key: h, rule: null };
  }

  function hostState(key) {
    let st = hosts.get(key);
    if (!st) {
      st = { running: 0, queued: 0, nextStart: 0, timer: null };
      hosts.set(key, st);
    }
    return st;
  }

  function armTimer(st, delay) {
    if (st.timer !== null) return;
    st.timer = startTimer(clock, () => {
      st.timer = null;
      pump();
    }, Math.max(0, delay));
  }

  function start(e, st, now) {
    running++;
    st.running++;
    st.queued--;
    if (e.minInterval > 0) st.nextStart = now + e.minInterval;
    if (e.unsub) e.unsub();
    let p;
    try {
      p = Promise.resolve(e.fn(e.signal));
    } catch (err) {
      p = Promise.reject(err);
    }
    const release = () => {
      running--;
      st.running--;
      pump();
    };
    // free the slot before the caller sees the result, so that stats() is already up to date
    p.then((v) => { release(); e.resolve(v); }, (err) => { release(); e.reject(err); });
  }

  function pump() {
    if (pumping) return;
    pumping = true;
    try {
      let i = 0;
      while (i < queue.length && running < maxConcurrent) {
        const e = queue[i];
        const st = hostState(e.key);
        if (st.running >= e.maxHost) { i++; continue; }
        const now = clock.now();
        if (e.minInterval > 0 && st.nextStart > now) {
          armTimer(st, st.nextStart - now);
          i++;
          continue;
        }
        queue.splice(i, 1);
        start(e, st, now);
      }
    } finally {
      pumping = false;
    }
  }

  return {
    /**
     * @template T
     * @param {string} host
     * @param {(signal: import('./types.mjs').CancelSignal) => Promise<T>} fn
     * @param {{ signal?: import('./types.mjs').CancelSignal }} [o]
     * @returns {Promise<T>}
     */
    schedule(host, fn, o) {
      const signal = (o && o.signal) || NEVER;
      return new Promise((resolve, reject) => {
        if (signal.aborted) {
          reject(signal.reason);
          return;
        }
        const { key, rule } = resolveHost(host);
        const st = hostState(key);
        const e = {
          key,
          fn,
          signal,
          resolve,
          reject,
          unsub: null,
          maxHost: Math.max(1, Math.floor(rule && rule.maxConcurrent) || perHostMax),
          minInterval: Math.max(0, Number(rule && rule.minIntervalMs) || 0),
        };
        st.queued++;
        queue.push(e);
        e.unsub = signal.onAbort((reason) => {
          const idx = queue.indexOf(e);
          if (idx === -1) return; // already started
          queue.splice(idx, 1);
          st.queued--;
          reject(reason);
          pump();
        });
        pump();
      });
    },
    stats() {
      const perHost = {};
      for (const [k, st] of hosts) {
        if (st.running || st.queued) perHost[k] = { running: st.running, queued: st.queued };
      }
      return { running, queued: queue.length, perHost };
    },
  };
}
