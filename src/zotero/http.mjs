// HttpAdapter over Zotero.HTTP.request (DESIGN §5.3). Every request carries a hard timeout and a
// canceller wired to the CancelSignal, so an aborted item really stops its in-flight XHRs.
// Source: app:chrome/content/zotero/xpcom/http.js (request :222, timeout :417-423, canceller :426-434).
//
// This module only imports src/core/* and receives `Zotero` by injection, so it is unit-tested
// in Node with a fake Zotero.HTTP.

import { FtpError, ERROR_CODE } from '../core/types.mjs';
import { redactURL } from '../core/redact.mjs';
import { hostOf } from '../core/ids.mjs';

const DEFAULT_TIMEOUT_MS = 20000;

// The plugin's own log lines carry only "scheme://host" of a URL (core/redact.mjs). Zotero's own HTTP layer writes
// the full request URL to the debug output (http.js:236-260); that part is outside this module.
export { redactURL };

// Public metadata APIs never need a login, so their requests go out without Zotero's cookie jar
// (Zotero.HTTP.request option `anon`, http.js:276-283). Decided here, by host (and path / Accept header for
// doi.org), not by each source: a new source or evidence request cannot forget it, and publisher landing pages
// and PDF downloads (which may need an institutional login cookie) cannot match by accident.
const ANON_API_HOSTS = new Set([
  'api.crossref.org', 'api.openalex.org', 'api.unpaywall.org', 'export.arxiv.org', 'dblp.org',
]);

/**
 * @param {{ url: string, headers?: Object<string,string> }} req
 * @returns {boolean} true for the public API requests that must not carry cookies
 */
export function isAnonymousRequest(req) {
  const host = hostOf(req.url);
  if (ANON_API_HOSTS.has(host)) return true;
  if (host !== 'doi.org') return false;
  let path = '';
  try { path = new URL(String(req.url).trim()).pathname; } catch (e) { return false; }
  if (path.startsWith('/api/handles/')) return true;
  // content negotiation for the DOI record (CSL-JSON); a plain doi.org link is a landing-page redirect
  const accept = Object.entries(req.headers || {}).find(([k]) => k.toLowerCase() === 'accept');
  return !!accept && /citationstyles\.csl\+json/i.test(String(accept[1]));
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
    if (isAnonymousRequest(req)) options.anon = true;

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

    // purpose, host and status only: no path, query string or fragment
    log('HTTP ' + (req.purpose || req.method || 'GET') + ' ' + (hostOf(req.url) || '?') + ' ' + status);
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
