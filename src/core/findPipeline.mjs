// Find-fulltext pipeline: discovery -> ranking -> download -> validation, with hard per-item deadlines
// and batch cancellation. DESIGN.md §3.3 and §5.1.10. Nothing here tries to defeat a bot check.

import {
  ITEM_STATUS, ATTEMPT_OUTCOME, ERROR_CODE, SOURCE_ID, TIER, MESSAGE_ID, FtpError, isFtpError,
} from './types.mjs';
import { withDeadline } from './timeout.mjs';
import { runPool } from './pool.mjs';
import { createHostLimiter } from './hostLimiter.mjs';
import {
  extractIdentifiers, hostOf, makeCandidate, normalizeURLForDedupe, refererFor, rewriteCandidateURL,
} from './ids.mjs';
import {
  sniffPdf, isAcceptablePdfContentType, decodeText, detectChallenge, extractPdfLinksFromHtml, extractMetaRefresh,
} from './pdfCheck.mjs';
import { matchTitleInText } from './text.mjs';
import { rankCandidates, isOfficialAttachment, isOfficialHost } from './rank.mjs';
import { enabledSources } from './sources/index.mjs';

const MIN_PDF_BYTES = 1024;
const MIN_TEXT_CHARS = 50;
const MAX_DECODE_BYTES = 2 * 1024 * 1024;
const NON_REGULAR = new Set(['attachment', 'note', 'annotation']);
// enabled native-* source -> Zotero.Attachments.getFileResolvers method
const NATIVE_METHOD_BY_SOURCE = [
  [SOURCE_ID.NATIVE_DOI, 'doi'],
  [SOURCE_ID.NATIVE_URL, 'url'],
  [SOURCE_ID.NATIVE_OA, 'oa'],
  [SOURCE_ID.NATIVE_CUSTOM, 'custom'],
];
// Display text is localised by the UI through messageId (+ messageArgs); `message` is an English technical fallback.
const STATUS_MESSAGES = {
  [ITEM_STATUS.SUCCESS]: [MESSAGE_ID.STATUS_SUCCESS, 'A PDF was found and passed validation'],
  [ITEM_STATUS.NONE]: [MESSAGE_ID.STATUS_NONE, 'No usable PDF found'],
  [ITEM_STATUS.TIMEOUT]: [MESSAGE_ID.STATUS_TIMEOUT, 'Timed out'],
  [ITEM_STATUS.NEEDS_MANUAL]: [MESSAGE_ID.STATUS_NEEDS_MANUAL, 'Bot check encountered; download manually'],
  [ITEM_STATUS.MISMATCH]: [MESSAGE_ID.STATUS_MISMATCH, 'The PDF found does not match the item title'],
  [ITEM_STATUS.FAILED]: [MESSAGE_ID.STATUS_FAILED, 'Request or validation failed'],
  [ITEM_STATUS.CANCELLED]: [MESSAGE_ID.STATUS_CANCELLED, 'Cancelled'],
};
const msgFor = (status) => {
  const m = STATUS_MESSAGES[status];
  return m ? { message: m[1], messageId: m[0] } : {};
};

// ---------------------------------------------------------------------------------------------

function redactURL(url) {
  return String(url).replace(/([?&](?:email|mailto|api_key|apikey|key|token)=)[^&#]*/gi, '$1REDACTED');
}

function toBytes(body) {
  if (body instanceof Uint8Array) return body;
  if (body && typeof body === 'object' && typeof body.byteLength === 'number') {
    // a raw binary buffer or another typed-array view
    return body.buffer ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : new Uint8Array(body);
  }
  return null;
}

function errMessage(e) {
  return String((e && e.message) || e);
}

function outcomeForError(e) {
  if (isFtpError(e, ERROR_CODE.TIMEOUT)) return ATTEMPT_OUTCOME.TIMEOUT;
  if (isFtpError(e, ERROR_CODE.CANCELLED)) return ATTEMPT_OUTCOME.CANCELLED;
  if (isFtpError(e, ERROR_CODE.TOO_LARGE)) return ATTEMPT_OUTCOME.TOO_LARGE;
  return ATTEMPT_OUTCOME.NETWORK_ERROR;
}

function isDerived(c) {
  return c.sourceId === SOURCE_ID.PAGE_META || c.sourceId === SOURCE_ID.PAGE_TRANSLATOR;
}

function looksHtml(ct, text) {
  return /html/i.test(ct || '') || /^\s*(?:<!doctype html|<html|<head|<body)/i.test(text || '');
}

function hasFullText(item) {
  return (item._attachments || []).some((a) =>
    (a.contentType === 'application/pdf' || a.contentType === 'application/epub+zip') &&
    a.linkMode !== 'linked_url' && a.linkMode !== 'embedded_image');
}

function baseResult(item, startedAt, now) {
  const r = {
    itemKey: item.key,
    title: item.title || '',
    status: ITEM_STATUS.NONE,
    attempts: [],
    manualLinks: [],
    durationMs: Math.max(0, now - startedAt),
  };
  if (item.itemID !== undefined) r.itemID = item.itemID;
  return r;
}

// ---------------------------------------------------------------------------------------------

/**
 * @param {import('./types.mjs').FinderDeps} deps  (see DESIGN.md §5.1.10)
 */
export function createFinder(deps) {
  const { http, pdf, native, clock, settings } = deps;
  const log = deps.log || (() => {});
  const limiter = deps.limiter || createHostLimiter({
    maxConcurrent: settings.maxConcurrentRequests,
    perHostMaxConcurrent: settings.perHostMaxConcurrent,
    hostRules: settings.hostRules,
    clock,
  });

  /** One HTTP request through the host limiter, with a hard timeout that aborts the request. */
  function doRequest(req, signal) {
    const ms = req.timeoutMs > 0 ? req.timeoutMs : settings.requestTimeoutMs;
    const full = { ...req, timeoutMs: ms };
    return limiter.schedule(hostOf(req.url), (lsig) =>
      withDeadline((dsig) => http.request(full, { signal: dsig }), ms, { clock, signal: lsig }), { signal });
  }

  async function findForItem(item, opts) {
    const o = opts || {};
    const startedAt = clock.now();
    const result = baseResult(item, startedAt, startedAt);

    // 1. skip rules
    if (NON_REGULAR.has(item.itemType)) {
      return { ...result, status: ITEM_STATUS.SKIPPED, message: 'Not a regular item', messageId: MESSAGE_ID.SKIP_NOT_REGULAR };
    }
    const ids = extractIdentifiers(item);
    if (settings.mode === 'replace-with-official') {
      const official = (item._attachments || []).some((a) => a.contentType === 'application/pdf' && isOfficialAttachment(item, ids, a));
      if (official) return { ...result, status: ITEM_STATUS.SKIPPED, message: 'An official version is already attached', messageId: MESSAGE_ID.SKIP_HAS_OFFICIAL };
    } else if (hasFullText(item)) {
      return { ...result, status: ITEM_STATUS.SKIPPED, message: 'A PDF is already attached', messageId: MESSAGE_ID.SKIP_HAS_PDF };
    }
    if (o.signal && o.signal.aborted) {
      return { ...result, status: ITEM_STATUS.CANCELLED, ...msgFor(ITEM_STATUS.CANCELLED) };
    }

    const state = {
      attempts: [],
      accepted: null,
      rejected: null,
      tried: new Set(),
      skipHosts: new Set(),
      budget: settings.maxCandidatesPerItem,
      timedOut: false,
      cancelled: false,
      internalError: null,
      closed: false,
    };

    const record = (candidate, outcome, extra, t0) => {
      if (state.closed) return null;
      const a = { candidate, outcome, elapsedMs: Math.max(0, clock.now() - t0), ...(extra || {}) };
      state.attempts.push(a);
      log(`[ftp] ${item.key} ${outcome} ${redactURL(candidate.url)}`);
      if (o.onEvent) {
        try { o.onEvent({ type: 'attempt', itemKey: item.key, attempt: a, done: 0, total: 1, running: 1 }); } catch (_e) { /* observer */ }
      }
      return a;
    };

    const guard = (sig) => { if (sig.aborted) throw sig.reason; };

    // ----- one candidate -------------------------------------------------------------------
    async function validatePdf(c, resp, bytes, sig, t0) {
      const finalURL = resp.url || c.url;
      const ct = resp.contentType || '';
      const ctNote = isAcceptablePdfContentType(ct) ? '' : `content-type ${ct} (PDF magic bytes present; warning only)`;
      if (bytes.length < MIN_PDF_BYTES) {
        record(c, ATTEMPT_OUTCOME.NOT_PDF, { httpStatus: resp.status, finalURL, message: 'File too small to be a valid PDF', messageId: MESSAGE_ID.PDF_TOO_SMALL }, t0);
        return;
      }
      let text;
      try {
        text = await pdf.extractText(bytes, { maxPages: 2, signal: sig });
      } catch (e) {
        guard(sig);
        if (isFtpError(e, ERROR_CODE.CANCELLED) || isFtpError(e, ERROR_CODE.TIMEOUT)) throw e;
        if (isFtpError(e, ERROR_CODE.VALIDATION_UNAVAILABLE) && settings.allowUnverifiedImport) {
          state.accepted = { candidate: c, bytes, finalURL, titleScore: null, totalPages: 0 };
          record(c, ATTEMPT_OUTCOME.ACCEPTED, { httpStatus: resp.status, finalURL, message: 'Accepted without validation (PDF validation unavailable)', messageId: MESSAGE_ID.IMPORTED_UNVERIFIED }, t0);
          return;
        }
        record(c, ATTEMPT_OUTCOME.VALIDATION_FAILED, { httpStatus: resp.status, finalURL, message: errMessage(e) }, t0);
        return;
      }
      guard(sig);
      const pages = (text && text.pages) || [];
      const joined = pages.join('\n');
      const totalPages = text && Number.isFinite(text.totalPages) ? text.totalPages : pages.length;
      const keepRejected = (score) => {
        if (!state.rejected || score > (state.rejected.titleScore || 0)) {
          state.rejected = { candidate: c, bytes, finalURL, titleScore: score, totalPages };
        }
      };
      if (joined.replace(/\s+/g, '').length < MIN_TEXT_CHARS) {
        keepRejected(0);
        record(c, ATTEMPT_OUTCOME.TITLE_UNCERTAIN, { httpStatus: resp.status, finalURL, message: 'No extractable text (possibly scanned); title cannot be checked', messageId: MESSAGE_ID.SCANNED_NO_TEXT }, t0);
        return;
      }
      const m = matchTitleInText(item.title || '', joined);
      const score = m.score;
      if (item.title && score >= settings.titleAccept) {
        state.accepted = { candidate: c, bytes, finalURL, titleScore: score, totalPages };
        record(c, ATTEMPT_OUTCOME.ACCEPTED, { httpStatus: resp.status, finalURL, titleScore: score, ...(ctNote ? { message: ctNote } : {}) }, t0);
        return;
      }
      keepRejected(score);
      const outcome = item.title && score < settings.titleReject ? ATTEMPT_OUTCOME.TITLE_MISMATCH : ATTEMPT_OUTCOME.TITLE_UNCERTAIN;
      record(c, outcome, { httpStatus: resp.status, finalURL, titleScore: score }, t0);
    }

    async function expandPage(c, resp, text, sig, t0) {
      const finalURL = resp.url || c.url;
      const derived = [];
      if (!isDerived(c)) {
        const push = (url, kind, sourceId, note) => {
          const rw = rewriteCandidateURL(url);
          const host = hostOf(rw.url);
          derived.push(makeCandidate({
            url: rw.url,
            kind: rw.kind || kind,
            sourceId,
            version: c.version,
            official: !!c.official || isOfficialHost(host, ids, item),
            note,
            referrer: finalURL,
            parentURL: c.parentURL || c.url,
          }));
        };
        for (const l of extractPdfLinksFromHtml(text, finalURL)) push(l.url, 'pdf', SOURCE_ID.PAGE_META, l.via);
        if (!derived.length) {
          const refresh = extractMetaRefresh(text, finalURL);
          if (refresh && normalizeURLForDedupe(refresh) !== normalizeURLForDedupe(finalURL)) push(refresh, 'page', SOURCE_ID.PAGE_META, 'meta-refresh');
        }
        if (!derived.length && native && native.findFileOnPage && settings.useNativeTranslators) {
          try {
            const r = await withDeadline((s) => native.findFileOnPage(text, finalURL, { signal: s }), settings.requestTimeoutMs, { clock, signal: sig });
            if (r && r.url) push(r.url, 'pdf', SOURCE_ID.PAGE_TRANSLATOR, 'site translator');
          } catch (e) {
            guard(sig);
          }
        }
      }
      if (!derived.length) {
        record(c, ATTEMPT_OUTCOME.NO_PDF_ON_PAGE, { httpStatus: resp.status, finalURL }, t0);
      }
      return derived;
    }

    function challengeAttempt(c, resp, ch, t0) {
      const finalURL = resp.url || c.url;
      record(c, ATTEMPT_OUTCOME.CHALLENGE, {
        httpStatus: resp.status,
        finalURL,
        landingURL: c.parentURL || c.url,
        challengeKind: ch.kind,
        message: ch.evidence,
      }, t0);
      state.skipHosts.add(hostOf(finalURL) || c.host);
    }

    /** @returns {Promise<import('./types.mjs').Candidate[]>} derived candidates to try next */
    async function attemptCandidate(c, sig) {
      const t0 = clock.now();
      const headers = { Accept: 'application/pdf,text/html;q=0.9,*/*;q=0.5' };
      // Same origin: full URL (no fragment); cross origin: origin only; never on an https -> http downgrade
      const referer = c.referrer ? refererFor(c.referrer, c.url) : '';
      if (referer) headers.Referer = referer;
      const req = {
        method: 'GET',
        url: c.url,
        headers,
        responseType: 'arraybuffer',
        timeoutMs: c.kind === 'pdf' ? settings.downloadTimeoutMs : settings.requestTimeoutMs,
        maxBytes: settings.maxPdfBytes,
        purpose: c.kind === 'pdf' ? 'pdf-download' : 'landing-page',
      };
      let resp;
      try {
        resp = await doRequest(req, sig);
      } catch (e) {
        guard(sig);
        record(c, outcomeForError(e), { message: errMessage(e) }, t0);
        return [];
      }
      guard(sig);
      const status = resp.status;
      const ct = resp.contentType || '';
      const bytes = toBytes(resp.body);
      if (status >= 200 && status < 300) {
        if (bytes && sniffPdf(bytes).isPdf) {
          await validatePdf(c, resp, bytes, sig, t0);
          return [];
        }
        const text = bytes
          ? decodeText(bytes.length > MAX_DECODE_BYTES ? bytes.subarray(0, MAX_DECODE_BYTES) : bytes, ct)
          : (typeof resp.body === 'string' ? resp.body : '');
        const ch = detectChallenge({ status, headers: resp.headers || {}, contentType: ct, text, url: resp.url || c.url });
        if (ch) { challengeAttempt(c, resp, ch, t0); return []; }
        if (looksHtml(ct, text)) return expandPage(c, resp, text, sig, t0);
        record(c, ATTEMPT_OUTCOME.NOT_PDF, { httpStatus: status, finalURL: resp.url || c.url, message: ct ? `content-type ${ct}` : 'Not a PDF', messageId: MESSAGE_ID.NOT_PDF, messageArgs: { contentType: ct || 'unknown' } }, t0);
        return [];
      }
      // 4xx / 5xx: a bot check first, otherwise a plain HTTP error
      const text = bytes ? decodeText(bytes.subarray(0, 200000), ct) : (typeof resp.body === 'string' ? resp.body : '');
      const ch = detectChallenge({ status, headers: resp.headers || {}, contentType: ct, text, url: resp.url || c.url });
      if (ch) { challengeAttempt(c, resp, ch, t0); return []; }
      record(c, ATTEMPT_OUTCOME.HTTP_ERROR, {
        httpStatus: status,
        finalURL: resp.url || c.url,
        ...(status === 401 || status === 403 ? { landingURL: c.parentURL || c.url } : {}),
        message: `HTTP ${status}`,
      }, t0);
      return [];
    }

    async function tryQueue(queue, sig) {
      while (queue.length && state.budget > 0 && !state.accepted) {
        guard(sig);
        const c = queue.shift();
        const key = normalizeURLForDedupe(c.url);
        if (state.tried.has(key)) {
          if (isDerived(c)) record(c, ATTEMPT_OUTCOME.DUPLICATE, {}, clock.now());
          continue;
        }
        if (state.skipHosts.has(c.host || hostOf(c.url))) continue;
        state.tried.add(key);
        state.budget--;
        const derived = await attemptCandidate(c, sig);
        if (derived.length) queue.unshift(...derived);
      }
    }

    // ----- discovery ---------------------------------------------------------------------------
    async function runSource(src, plan, ctx, sig) {
      const reqs = plan.requests || [];
      if (!reqs.length) return [];
      const responses = await Promise.all(reqs.map(async (req) => {
        const t0 = clock.now();
        const pseudo = makeCandidate({ url: redactURL(req.url), kind: 'page', sourceId: src.id, note: req.purpose });
        try {
          const r = await doRequest(req, sig);
          if (r && r.status >= 400 && r.status !== 404) {
            record(pseudo, ATTEMPT_OUTCOME.HTTP_ERROR, { httpStatus: r.status, message: `${req.purpose}: HTTP ${r.status}` }, t0);
          }
          return r;
        } catch (e) {
          guard(sig);
          record(pseudo, outcomeForError(e), { message: `${req.purpose}: ${errMessage(e)}` }, t0);
          return isFtpError(e) ? e : new FtpError(ERROR_CODE.NETWORK, errMessage(e));
        }
      }));
      guard(sig);
      if (!src.parse) return [];
      try {
        return src.parse(ctx, responses) || [];
      } catch (e) {
        record(makeCandidate({ url: `source:${src.id}`, kind: 'page', sourceId: src.id }), ATTEMPT_OUTCOME.NETWORK_ERROR, { message: `parse: ${errMessage(e)}` }, clock.now());
        return [];
      }
    }

    async function runNative(sig) {
      const enabled = new Set(settings.sources.filter((s) => s.enabled && String(s.id).startsWith('native-')).map((s) => s.id));
      if (!native || !native.getResolverCandidates || !enabled.size) return [];
      const methods = NATIVE_METHOD_BY_SOURCE.filter(([id]) => enabled.has(id)).map(([, m]) => m);
      if (!methods.length) return [];
      const t0 = clock.now();
      try {
        const list = await withDeadline((s) => native.getResolverCandidates(item, { signal: s, methods }), settings.requestTimeoutMs, { clock, signal: sig });
        return (list || []).filter((c) => enabled.has(c.sourceId)).map((c) => ({ ...c, host: c.host || hostOf(c.url) }));
      } catch (e) {
        guard(sig);
        record(makeCandidate({ url: 'zotero:native-resolvers', kind: 'page', sourceId: SOURCE_ID.NATIVE_DOI, note: 'native resolvers' }), outcomeForError(e), { message: errMessage(e) }, t0);
        return [];
      }
    }

    async function run(sig) {
      const ctx = { item, ids, settings };
      const planned = [];
      for (const src of enabledSources(settings)) {
        try {
          planned.push({ src, plan: src.plan(ctx) || {} });
        } catch (e) {
          record(makeCandidate({ url: `source:${src.id}`, kind: 'page', sourceId: src.id }), ATTEMPT_OUTCOME.NETWORK_ERROR, { message: `plan: ${errMessage(e)}` }, clock.now());
        }
      }
      const syncCands = planned.flatMap((p) => p.plan.candidates || []);

      // Stage 1: an official PDF we can name without any lookup (ACL id, arXiv id of a preprint).
      const first = rankCandidates(item, ids, syncCands, settings).filter((c) => c.tier === TIER.OFFICIAL_PDF);
      await tryQueue(first, sig);
      if (state.accepted) return;

      // Stage 2: full discovery, all sources in parallel.
      const jobs = planned.map((p) => runSource(p.src, p.plan, ctx, sig));
      jobs.push(runNative(sig));
      const found = await Promise.all(jobs);
      guard(sig);
      const all = syncCands.concat(...found);
      await tryQueue(rankCandidates(item, ids, all, settings), sig);
    }

    // ----- run under the item deadline -----------------------------------------------------------
    try {
      await withDeadline((sig) => run(sig), settings.itemTimeoutMs, { clock, signal: o.signal });
    } catch (e) {
      if (o.signal && o.signal.aborted) state.cancelled = true;
      else if (isFtpError(e, ERROR_CODE.TIMEOUT)) state.timedOut = true;
      else if (isFtpError(e, ERROR_CODE.CANCELLED)) state.cancelled = true;
      else state.internalError = e;
    }
    state.closed = true;

    // ----- summary --------------------------------------------------------------------------------
    const attempts = state.attempts.slice();
    const has = (...outs) => attempts.some((a) => outs.includes(a.outcome));
    let status;
    let message;
    if (state.cancelled) status = ITEM_STATUS.CANCELLED;
    else if (state.accepted) status = ITEM_STATUS.SUCCESS;
    else if (has(ATTEMPT_OUTCOME.CHALLENGE)) status = ITEM_STATUS.NEEDS_MANUAL;
    else if (has(ATTEMPT_OUTCOME.TITLE_MISMATCH, ATTEMPT_OUTCOME.TITLE_UNCERTAIN)) status = ITEM_STATUS.MISMATCH;
    else if (state.timedOut || (attempts.length > 0 && attempts.every((a) => a.outcome === ATTEMPT_OUTCOME.TIMEOUT))) status = ITEM_STATUS.TIMEOUT;
    else if (state.internalError || has(ATTEMPT_OUTCOME.NETWORK_ERROR, ATTEMPT_OUTCOME.VALIDATION_FAILED, ATTEMPT_OUTCOME.TOO_LARGE) ||
      attempts.some((a) => a.outcome === ATTEMPT_OUTCOME.HTTP_ERROR && a.httpStatus !== 404 && a.httpStatus !== 410)) status = ITEM_STATUS.FAILED;
    else status = ITEM_STATUS.NONE;
    const sm = msgFor(status);
    message = state.internalError ? `Internal error: ${errMessage(state.internalError)}` : sm.message;

    const manual = [];
    for (const a of attempts) {
      if (a.landingURL && !manual.includes(a.landingURL)) manual.push(a.landingURL);
    }
    if (ids.doi && ![ITEM_STATUS.SUCCESS, ITEM_STATUS.CANCELLED].includes(status)) {
      const link = 'https://doi.org/' + ids.doi;
      if (!manual.includes(link)) manual.push(link);
    }

    const out = {
      ...baseResult(item, startedAt, clock.now()),
      status,
      attempts,
      manualLinks: manual,
      message,
      messageId: sm.messageId,
    };
    if (status === ITEM_STATUS.SUCCESS) out.accepted = state.accepted;
    if (state.rejected && status !== ITEM_STATUS.SUCCESS && status !== ITEM_STATUS.CANCELLED) out.rejected = state.rejected;
    return out;
  }

  return { findForItem };
}

// ---------------------------------------------------------------------------------------------

function emptyCounts() {
  const counts = {};
  for (const v of Object.values(ITEM_STATUS)) counts[v] = 0;
  return counts;
}

/**
 * Runs the finder over many items with an item-level task pool and a shared host limiter.
 * Cancelling `opts.signal` aborts every in-flight request; results of cancelled items have status
 * 'cancelled' and `onItemResult` is not called for them or for anything that finishes after the abort.
 * After `onItemResult` returns a result that carries an `attachmentID`, the PDF bytes are released.
 * @param {import('./types.mjs').ItemSnapshot[]} items
 * @param {import('./types.mjs').FinderDeps} deps
 * @param {{ signal?: import('./types.mjs').CancelSignal, onProgress?(e: import('./types.mjs').ProgressEvent): void,
 *           onItemResult?(r: import('./types.mjs').ItemFindResult): Promise<import('./types.mjs').ItemFindResult|void> }} [opts]
 * @returns {Promise<import('./types.mjs').BatchSummary>}
 */
export async function runFindBatch(items, deps, opts) {
  const o = opts || {};
  const { settings, clock } = deps;
  const startedAt = clock.now();
  const limiter = deps.limiter || createHostLimiter({
    maxConcurrent: settings.maxConcurrentRequests,
    perHostMaxConcurrent: settings.perHostMaxConcurrent,
    hostRules: settings.hostRules,
    clock,
  });
  const finder = createFinder({ ...deps, limiter });
  const total = items.length;
  let done = 0;
  let running = 0;
  const emit = (e) => {
    if (!o.onProgress) return;
    try { o.onProgress({ done, total, running, ...e }); } catch (_e) { /* observer */ }
  };
  const cancelledResult = (item) => ({
    ...baseResult(item, startedAt, clock.now()),
    status: ITEM_STATUS.CANCELLED,
    ...msgFor(ITEM_STATUS.CANCELLED),
  });
  const aborted = () => !!(o.signal && o.signal.aborted);

  const tasks = items.map((item) => async (signal) => {
    running++;
    emit({ type: 'item-start', itemKey: item.key });
    try {
      let r = await finder.findForItem(item, {
        signal,
        onEvent: (e) => emit({ type: 'attempt', itemKey: e.itemKey, attempt: e.attempt }),
      });
      if (aborted()) {
        // Finished after the user pressed cancel: nothing is imported, so a found PDF is dropped.
        return r.status === ITEM_STATUS.SUCCESS ? cancelledResult(item) : r;
      }
      if (o.onItemResult) {
        try {
          const replaced = await o.onItemResult(r);
          if (replaced) r = replaced;
        } catch (e) {
          r = { ...r, status: ITEM_STATUS.FAILED, message: `Import failed: ${errMessage(e)}`, messageId: MESSAGE_ID.IMPORT_FAILED, messageArgs: { error: errMessage(e) } };
        }
        if (r.attachmentID !== undefined && r.accepted) r = { ...r, accepted: { ...r.accepted, bytes: new Uint8Array(0) } };
      }
      return r;
    } finally {
      running--;
    }
  });

  const settled = await runPool(tasks, {
    concurrency: settings.maxConcurrentItems,
    signal: o.signal,
    onSettled(i, s) {
      done++;
      const result = s.ok ? s.value
        : isFtpError(s.error, ERROR_CODE.CANCELLED) ? cancelledResult(items[i])
          : { ...baseResult(items[i], startedAt, clock.now()), status: ITEM_STATUS.FAILED, message: errMessage(s.error), messageId: MESSAGE_ID.STATUS_FAILED };
      emit({ type: 'item-done', itemKey: items[i].key, result });
    },
  });

  const results = settled.map((s, i) => {
    if (s.ok) return s.value;
    return isFtpError(s.error, ERROR_CODE.CANCELLED)
      ? cancelledResult(items[i])
      : { ...baseResult(items[i], startedAt, clock.now()), status: ITEM_STATUS.FAILED, message: errMessage(s.error), messageId: MESSAGE_ID.STATUS_FAILED };
  });
  const counts = emptyCounts();
  for (const r of results) counts[r.status] = (counts[r.status] || 0) + 1;
  const summary = {
    total,
    counts,
    results,
    startedAt,
    finishedAt: clock.now(),
    cancelled: aborted(),
  };
  emit({ type: 'batch-done' });
  return summary;
}
