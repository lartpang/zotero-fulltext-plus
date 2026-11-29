// HttpAdapter over Zotero.HTTP.request (DESIGN §5.3). Every request carries a hard timeout and a
// canceller wired to the CancelSignal, so an aborted item really stops its in-flight XHRs.
// Source: app:chrome/content/zotero/xpcom/http.js (request :222, timeout :417-423, canceller :426-434).
//
// This module only imports src/core/types.mjs and receives `Zotero` by injection, so it is unit-tested
// in Node with a fake Zotero.HTTP.

import { FtpError, ERROR_CODE } from '../core/types.mjs';

const DEFAULT_TIMEOUT_MS = 20000;

/** Remove e-mail addresses and API keys from a URL or message before it reaches the debug log. */
export function redactURL(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(/([?&](?:email|mailto|api_key|apikey|key|token)=)[^&#\s]*/gi, '$1***')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, '***@***');
}

/** Parse XMLHttpRequest#getAllResponseHeaders() into a lower-cased header map. */
export function parseResponseHeaders(raw) {
  const out = {};
  if (!raw) return out;
  for (const line of String(raw).split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const name = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    out[name] = name in out ? out[name] + ', ' + value : value;
  }
  return out;
}

function isInstance(e, ctor) {
  return typeof ctor === 'function' && e instanceof ctor;
}

/**
 * @param {{ Zotero: any, log?: (msg: string) => void, defaultTimeoutMs?: number }} deps
 * @returns {import('../core/types.mjs').HttpAdapter}
 */
export function createZoteroHttp({ Zotero, log = () => {}, defaultTimeoutMs = DEFAULT_TIMEOUT_MS }) {
  async function request(req, opts = {}) {
    const signal = opts.signal;
    if (signal && signal.aborted) throw signal.reason || new FtpError(ERROR_CODE.CANCELLED);

    const timeout = Number.isFinite(req.timeoutMs) && req.timeoutMs > 0 ? req.timeoutMs : defaultTimeoutMs;
    const maxBytes = Number.isFinite(req.maxBytes) && req.maxBytes > 0 ? req.maxBytes : 0;
    let tooLarge = false;
    let unsubscribe = null;

    const options = {
      headers: req.headers || {},
      responseType: req.responseType || 'text',
      timeout,
      // Return 4xx/5xx to the caller; the pipeline classifies them (needs-manual, http-error ...)
      successCodes: false,
      // No automatic retry on 5xx / 429 / 503 (red line 5: be polite to servers)
      errorDelayMax: 0,
      noRetryOnThrottle: true,
      cancellerReceiver: (cancel) => {
        if (signal) unsubscribe = signal.onAbort(() => cancel());
      },
      requestObserver: (xhr) => {
        if (!maxBytes) return;
        const abortTooLarge = () => {
          if (tooLarge) return;
          tooLarge = true;
          try { xhr.abort(); } catch (e) { /* already finished */ }
        };
        try {
          xhr.addEventListener('readystatechange', () => {
            if (xhr.readyState !== 2) return; // HEADERS_RECEIVED
            const len = parseInt(xhr.getResponseHeader('Content-Length'), 10);
            if (Number.isFinite(len) && len > maxBytes) abortTooLarge();
          });
          xhr.addEventListener('progress', (ev) => {
            if (ev && ev.loaded > maxBytes) abortTooLarge();
          });
        } catch (e) {
          log('requestObserver failed: ' + redactURL(String(e && e.message || e)));
        }
      },
    };
    if (req.body !== undefined && req.body !== null) options.body = req.body;

    let xhr;
    try {
      xhr = await Zotero.HTTP.request(req.method || 'GET', req.url, options);
    } catch (e) {
      throw mapError(e, req, signal, Zotero);
    } finally {
      if (unsubscribe) {
        try { unsubscribe(); } catch (e) { /* ignore */ }
      }
    }

    if (tooLarge) {
      throw new FtpError(ERROR_CODE.TOO_LARGE, 'response larger than ' + maxBytes + ' bytes', { url: req.url });
    }
    if (signal && signal.aborted) throw signal.reason || new FtpError(ERROR_CODE.CANCELLED);

    const status = xhr.status;
    if (!status) {
      // XHR finished without an HTTP status: connection refused, TLS failure, DNS error ...
      throw new FtpError(ERROR_CODE.NETWORK, 'no HTTP status', { url: req.url });
    }

    const headers = parseResponseHeaders(xhr.getAllResponseHeaders ? xhr.getAllResponseHeaders() : '');
    const contentType = (headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const finalURL = xhr.responseURL || req.url;

    let body;
    switch (req.responseType) {
      case 'arraybuffer': {
        const r = xhr.response;
        body = r ? new Uint8Array(r) : new Uint8Array(0);
        if (maxBytes && body.byteLength > maxBytes) {
          throw new FtpError(ERROR_CODE.TOO_LARGE, 'response larger than ' + maxBytes + ' bytes', { url: req.url });
        }
        break;
      }
      case 'json':
        body = xhr.response === undefined ? null : xhr.response;
        break;
      default:
        body = typeof xhr.response === 'string' ? xhr.response : (xhr.responseText || '');
    }

    log('HTTP ' + (req.purpose || req.method || 'GET') + ' ' + status + ' ' + redactURL(req.url));
    return { status, url: finalURL, headers, contentType, body };
  }

  return { request };
}

function mapError(e, req, signal, Zotero) {
  const H = Zotero.HTTP || {};
  if (signal && signal.aborted) {
    // The signal's reason is authoritative: it says whether this was the item deadline or a user cancel
    return signal.reason || new FtpError(ERROR_CODE.CANCELLED);
  }
  if (e && e.name === 'FtpError') return e;
  if (isInstance(e, H.TimeoutException)) {
    return new FtpError(ERROR_CODE.TIMEOUT, e.message, { url: req.url, cause: e });
  }
  if (isInstance(e, H.CancelledException)) {
    return new FtpError(ERROR_CODE.CANCELLED, e.message, { url: req.url, cause: e });
  }
  if (isInstance(e, H.BrowserOfflineException)) {
    return new FtpError(ERROR_CODE.NETWORK, 'offline', { url: req.url, cause: e });
  }
  if (isInstance(e, H.UnexpectedStatusException)) {
    if (!e.status) return new FtpError(ERROR_CODE.NETWORK, e.message, { url: req.url, cause: e });
    return new FtpError(ERROR_CODE.HTTP_STATUS, e.message, { status: e.status, url: req.url, cause: e });
  }
  return new FtpError(ERROR_CODE.NETWORK, String(e && e.message || e), { url: req.url, cause: e });
}
