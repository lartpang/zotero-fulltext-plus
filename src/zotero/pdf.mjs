// PdfAdapter over the Zotero document worker (DESIGN §5.3, §9).
//
// Zotero has no public buffer-based PDF API (Zotero.PDFWorker.getFullText takes an attachment itemID),
// so validation of a PDF that is not yet imported goes through the worker queue's internal helpers:
//   Zotero.PDFWorker._enqueue(fn, isPriority)  app:chrome/content/zotero/xpcom/pdfWorker/manager.js:69
//   Zotero.PDFWorker._query(action, data, transfer)                                          manager.js:81
// worker actions (resource/document-worker/worker.js): pdf.getFulltext (:168755, impl :157295),
// pdf.getRecognizerData (:168772, impl :157509), pdf.deletePages (:168726, impl :157218).
//
// Rules: feature-detect the internals (fall back to FtpError('validation-unavailable')), copy the
// buffer before transferring it, and NEVER call the itemID-based deletePages/rotatePages helpers,
// which rewrite the user's stored attachments.

import { FtpError, ERROR_CODE } from '../core/types.mjs';

const NOT_A_PDF_ERRORS = new Set(['InvalidPDFException', 'FormatError', 'MissingPDFException', 'XRefParseException']);

function workerErrorToFtp(e) {
  let name = e && e.name;
  let message = String(e && e.message || e);
  try {
    const parsed = JSON.parse(message);
    if (parsed && typeof parsed === 'object') {
      name = parsed.name || name;
      message = parsed.message || message;
    }
  } catch (err) { /* plain message */ }
  if (NOT_A_PDF_ERRORS.has(name)) return new FtpError(ERROR_CODE.NOT_PDF, message, { cause: e });
  return new FtpError(ERROR_CODE.VALIDATION_UNAVAILABLE, (name ? name + ': ' : '') + message, { cause: e });
}

function copyBuffer(bytes) {
  // Uint8Array#slice allocates a fresh ArrayBuffer of exactly the view's length
  return bytes.slice().buffer;
}

/**
 * @param {{ Zotero: any }} deps
 * @returns {import('../core/types.mjs').PdfAdapter}
 */
export function createZoteroPdf({ Zotero }) {
  function worker() {
    const w = Zotero && Zotero.PDFWorker;
    if (!w || typeof w._enqueue !== 'function' || typeof w._query !== 'function') {
      throw new FtpError(ERROR_CODE.VALIDATION_UNAVAILABLE, 'Zotero.PDFWorker internal API not available');
    }
    return w;
  }

  // The worker offers no cancellation: abort only stops waiting (soft abort); the queue entry still drains.
  function race(promise, signal) {
    if (!signal) return promise;
    if (signal.aborted) return Promise.reject(signal.reason || new FtpError(ERROR_CODE.CANCELLED));
    let unsubscribe = () => {};
    const aborted = new Promise((_, reject) => {
      unsubscribe = signal.onAbort((reason) => reject(reason || new FtpError(ERROR_CODE.CANCELLED)));
    });
    return Promise.race([promise, aborted]).finally(() => unsubscribe());
  }

  async function run(action, bytes, extra, signal) {
    const w = worker();
    if (signal && signal.aborted) throw signal.reason || new FtpError(ERROR_CODE.CANCELLED);
    const buf = copyBuffer(bytes);
    const job = w._enqueue(async () => {
      // aborted while waiting in the queue: do not bother the worker
      if (signal && signal.aborted) throw signal.reason || new FtpError(ERROR_CODE.CANCELLED);
      try {
        return await w._query(action, { buf, ...extra }, [buf]);
      } catch (e) {
        throw workerErrorToFtp(e);
      }
    }, false);
    return race(job, signal);
  }

  async function extractText(bytes, opts = {}) {
    const extra = {};
    if (Array.isArray(opts.pageIndexes)) extra.pageIndexes = opts.pageIndexes;
    else if (Number.isInteger(opts.maxPages) && opts.maxPages > 0) extra.maxPages = opts.maxPages;
    const res = await run('pdf.getFulltext', bytes, extra, opts.signal);
    const text = typeof res.text === 'string' ? res.text : '';
    const pages = res.extractedPages ? text.split('\f') : [];
    return { pages, totalPages: res.totalPages };
  }

  async function getRecognizerData(bytes, opts = {}) {
    return run('pdf.getRecognizerData', bytes, {}, opts.signal);
  }

  /** Keep pages [keepStartIndex, keepEndIndex] (0-based, inclusive); works on a copy of `bytes`. */
  async function slicePages(bytes, keepStartIndex, keepEndIndex) {
    if (!Number.isInteger(keepStartIndex) || !Number.isInteger(keepEndIndex) ||
        keepStartIndex < 0 || keepEndIndex < keepStartIndex) {
      throw new FtpError(ERROR_CODE.INTERNAL, 'invalid page range ' + keepStartIndex + '-' + keepEndIndex);
    }
    const probe = await run('pdf.getFulltext', bytes, { pageIndexes: [0] });
    const total = probe.totalPages;
    if (!Number.isInteger(total) || keepEndIndex >= total) {
      throw new FtpError(ERROR_CODE.INTERNAL, 'page range exceeds document length (' + total + ' pages)');
    }
    const drop = [];
    for (let i = 0; i < total; i++) {
      if (i < keepStartIndex || i > keepEndIndex) drop.push(i);
    }
    if (!drop.length) return bytes.slice();
    const res = await run('pdf.deletePages', bytes, { pageIndexes: drop });
    return new Uint8Array(res.buf);
  }

  return { extractText, getRecognizerData, slicePages };
}
