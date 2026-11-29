// NativeAdapter: Zotero's own "Find Available PDF" sources (DESIGN §5.3).
//   Zotero.Attachments.getFileResolvers(item, methods, automatic)  app:chrome/content/zotero/xpcom/attachments.js:1275
//     -> object resolvers ({url|pageURL, accessMethod, articleVersion, referrer}) for DOI/URL/PMC,
//        function resolvers for the Zotero OA service (:1318) and user resolvers from
//        extensions.zotero.findPDFs.resolvers (:1372-1477, own 10 s / 5 s timeouts, not cancellable).
//   Zotero.Utilities.Internal.getFileFromDocument(doc)             app:chrome/content/zotero/xpcom/utilities_internal.js:1475
//     -> runs a site translator on a document; not cancellable.
// Function resolvers and translators cannot be aborted, so they get a soft deadline: we stop waiting and
// ignore the late result. This module never touches the bot-challenge machinery (red line 2).

import { FtpError, ERROR_CODE, SOURCE_ID, VERSION } from '../core/types.mjs';

const DEFAULT_SOFT_DEADLINE_MS = 20000;
const ALL_METHODS = ['doi', 'url', 'oa', 'custom'];

function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
}

function mapSourceId(accessMethod) {
  switch (accessMethod) {
    case 'doi': return SOURCE_ID.NATIVE_DOI;
    case 'url': return SOURCE_ID.NATIVE_URL;
    case 'oa': return SOURCE_ID.NATIVE_OA;
    default: return SOURCE_ID.NATIVE_CUSTOM;
  }
}

function mapVersion(v) {
  return v === VERSION.PUBLISHED || v === VERSION.ACCEPTED || v === VERSION.SUBMITTED ? v : null;
}

/** Resolver result object -> Candidate. */
export function resolverToCandidate(r) {
  const url = r.url || r.pageURL;
  if (!url || typeof url !== 'string') return null;
  const isCustom = mapSourceId(r.accessMethod) === SOURCE_ID.NATIVE_CUSTOM;
  const cand = {
    url,
    kind: r.url ? 'pdf' : 'page',
    sourceId: mapSourceId(r.accessMethod),
    host: hostOf(url),
    version: mapVersion(r.articleVersion),
    official: false,
  };
  if (r.referrer) cand.referrer = r.referrer;
  if (isCustom && r.accessMethod) cand.note = String(r.accessMethod);
  return cand;
}

/**
 * Wait for `promise`, but give up after `ms` (or when `signal` aborts). The underlying work keeps running.
 */
export function softDeadline(promise, ms, { clock, signal } = {}) {
  return new Promise((resolve, reject) => {
    let done = false;
    let timer = null;
    let unsubscribe = null;
    const finish = (fn, value) => {
      if (done) return;
      done = true;
      if (timer !== null) clock.clearTimeout(timer);
      if (unsubscribe) unsubscribe();
      fn(value);
    };
    if (signal) {
      if (signal.aborted) return finish(reject, signal.reason || new FtpError(ERROR_CODE.CANCELLED));
      unsubscribe = signal.onAbort((reason) => finish(reject, reason || new FtpError(ERROR_CODE.CANCELLED)));
    }
    if (ms > 0) {
      timer = clock.setTimeout(() => finish(reject, new FtpError(ERROR_CODE.TIMEOUT, 'soft deadline ' + ms + ' ms')), ms);
    }
    Promise.resolve(promise).then((v) => finish(resolve, v), (e) => finish(reject, e));
  });
}

/**
 * @param {{ Zotero: any, clock: import('../core/types.mjs').Clock, deadlineMs?: number,
 *           log?: (m: string) => void, getDOMParser?: () => any }} deps
 * @returns {import('../core/types.mjs').NativeAdapter}
 */
export function createZoteroNative({ Zotero, clock, deadlineMs = DEFAULT_SOFT_DEADLINE_MS, log = () => {}, getDOMParser }) {
  function newDOMParser() {
    if (getDOMParser) return getDOMParser();
    if (typeof DOMParser !== 'undefined') return new DOMParser();
    const win = Zotero.getMainWindow && Zotero.getMainWindow();
    if (win && win.DOMParser) return new win.DOMParser();
    throw new FtpError(ERROR_CODE.INTERNAL, 'DOMParser not available');
  }

  // `methods`: subset of getFileResolvers' methods the caller wants (derived from the enabled native-* sources).
  // Omitted -> all four; an empty list -> nothing is requested at all (no DOI/URL leaves the machine).
  async function getResolverCandidates(item, { signal, methods } = {}) {
    const wanted = Array.isArray(methods)
      ? ALL_METHODS.filter((m) => methods.includes(m))
      : ALL_METHODS.slice();
    if (!wanted.length) return [];
    let zItem;
    try { zItem = Zotero.Items.get(item.itemID); } catch (e) { zItem = null; }
    if (!zItem) return [];
    let resolvers;
    try {
      resolvers = Zotero.Attachments.getFileResolvers(zItem, wanted, false);
    } catch (e) {
      log('getFileResolvers failed: ' + (e && e.message));
      return [];
    }

    const out = [];
    const pending = [];
    for (const r of resolvers) {
      if (typeof r === 'function') {
        pending.push(
          softDeadline(Promise.resolve().then(() => r()), deadlineMs, { clock, signal })
            .then((list) => {
              for (const o of Array.isArray(list) ? list : []) {
                const c = resolverToCandidate(o);
                if (c) out.push(c);
              }
            })
            .catch((e) => {
              if (signal && signal.aborted) return;
              log('native resolver failed: ' + (e && e.message));
            })
        );
      } else {
        const c = resolverToCandidate(r);
        if (c) out.push(c);
      }
    }
    await Promise.all(pending);
    if (signal && signal.aborted) throw signal.reason || new FtpError(ERROR_CODE.CANCELLED);
    return out;
  }

  async function findFileOnPage(html, url, { signal } = {}) {
    const doc = newDOMParser().parseFromString(html, 'text/html');
    const wrapped = Zotero.HTTP.wrapDocument(doc, url);
    const res = await softDeadline(
      Zotero.Utilities.Internal.getFileFromDocument(wrapped), deadlineMs, { clock, signal });
    if (!res || !res.url) return null;
    if (res.mimeType && res.mimeType !== 'application/pdf') return null;
    return { url: res.url };
  }

  return { getResolverCandidates, findFileOnPage };
}
