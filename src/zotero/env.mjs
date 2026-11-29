// Process-wide environment of the integration layer (DESIGN §5.3): the Zotero object, the injected clock,
// the plugin context and a redacting debug logger. Only src/zotero/* imports this module.
//
// ES modules loaded by importESModule run in the system global, which has no setTimeout; timers come
// from the bootstrap scope (see addon/bootstrap.js) through setContext().

import { PREF_PREFIX } from '../core/types.mjs';
import { redactURL, createZoteroHttp } from './http.mjs';
import { createZoteroPdf } from './pdf.mjs';
import { createZoteroSchema } from './schema.mjs';
import { createImporter } from './importer.mjs';
import { createMetadataWriter } from './metadataWriter.mjs';
import { createBatchRegistry } from './batchState.mjs';

function loadZotero() {
  const g = globalThis;
  if (g.ChromeUtils && typeof g.ChromeUtils.importESModule === 'function') {
    return g.ChromeUtils.importESModule('chrome://zotero/content/zotero.mjs').Zotero;
  }
  // Node (unit tests) has no Zotero; tests may provide a stub before importing this module
  return g.__FTP_TEST_ZOTERO__ || null;
}

export const Zotero = loadZotero();

let context = {
  id: 'fulltext-plus@fulltext-plus.local',
  version: '',
  rootURI: '',
  buildId: '',
  clockImpl: null,
};

export function setContext({ id, version, rootURI, buildId, clock }) {
  context = { id, version, rootURI, buildId, clockImpl: clock || null };
}

export function getContext() {
  return context;
}

/** Clock handed to the core; delegates to the clock injected by bootstrap.js. */
export const clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => {
    if (!context.clockImpl) throw new Error('Fulltext Plus: clock not initialised');
    return context.clockImpl.setTimeout(fn, ms);
  },
  clearTimeout: (handle) => {
    if (context.clockImpl) context.clockImpl.clearTimeout(handle);
  },
};

export function isDebug() {
  try {
    return !!Zotero.Prefs.get(PREF_PREFIX + 'debugLog', true);
  } catch (e) {
    return false;
  }
}

/** Debug log. Off unless the debugLog preference is set; URLs are cut down to their host and e-mail addresses are masked. */
export function log(msg) {
  if (!Zotero || !isDebug()) return;
  try {
    Zotero.debug('[Fulltext Plus] ' + redactURL(String(msg)));
  } catch (e) { /* logging must never break a run */ }
}

/** Zotero.logError with the same redaction: an error text that holds a URL or an e-mail address is masked first. */
export function logError(e) {
  try {
    let err = e;
    if (e && typeof e.message === 'string') {
      const message = redactURL(e.message);
      if (message !== e.message) {
        err = new Error(message);
        err.name = e.name || 'Error';
        err.stack = redactURL(String(e.stack || ''));
      }
    }
    Zotero.logError(err);
  } catch (err) { /* ignore */ }
}

/** Localised string from the main window's Fluent bundle; falls back to the message ID. */
export async function l10n(id, args) {
  try {
    const win = Zotero.getMainWindow();
    const text = await win.document.l10n.formatValue(id, args);
    return text || id;
  } catch (e) {
    return id;
  }
}

/** Short toast through Zotero's own progress window (auto-closes). */
export async function notify(headlineID, bodyID, args) {
  try {
    const pw = new Zotero.ProgressWindow({ closeOnClick: true });
    pw.changeHeadline(await l10n(headlineID));
    if (bodyID) pw.addDescription(await l10n(bodyID, args));
    pw.show();
    pw.startCloseTimer(6000);
  } catch (e) {
    logError(e);
  }
}

// ---------------------------------------------------------------------------
// Lazily created singletons shared by the runners
// ---------------------------------------------------------------------------

/** Registry of running and finished batches (find / metadata / folder). */
export const batches = createBatchRegistry({ clock });

let httpAdapter = null;
let pdfAdapter = null;
let schemaInfo = null;
let importer = null;
let writer = null;

export function getHttp() {
  if (!httpAdapter) httpAdapter = createZoteroHttp({ Zotero, log });
  return httpAdapter;
}

export function getPdf() {
  if (!pdfAdapter) pdfAdapter = createZoteroPdf({ Zotero });
  return pdfAdapter;
}

export function getSchema() {
  if (!schemaInfo) schemaInfo = createZoteroSchema({ Zotero });
  return schemaInfo;
}

export function getImporter() {
  if (!importer) {
    importer = createImporter({
      Zotero,
      IOUtils: globalThis.IOUtils,
      PathUtils: globalThis.PathUtils,
      pdf: getPdf(),
      attachmentTitle: () => {
        try {
          return Zotero.Prefs.get(PREF_PREFIX + 'attachmentTitle', true) || 'Full Text PDF';
        } catch (e) {
          return 'Full Text PDF';
        }
      },
    });
  }
  return importer;
}

export function getMetadataWriter() {
  if (!writer) writer = createMetadataWriter({ Zotero });
  return writer;
}

/** Open a URL in the system browser; only http(s) is ever launched. */
export function openExternalURL(url) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url)) Zotero.launchURL(url);
}
