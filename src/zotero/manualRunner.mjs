// Zotero-bound glue for the manual-download helper (see manualQueue.mjs for the logic and its tests):
// builds the singleton controller from the real Zotero objects and opens the queue window.
//   Zotero.Items.getByLibraryAndKey   app:chrome/content/zotero/xpcom/data/dataObjects.js:320
//   item.numFileAttachmentsWithContentType  data/item.js:2857      Zotero.Attachments.FIND_AVAILABLE_FILE_TYPES attachments.js:43
//   FileUtils.getDir('Home', [])      resource://gre/modules/FileUtils.sys.mjs (as used in fileInterface.js:330)

import { Zotero, log, logError, l10n, getImporter, getPdf, openExternalURL } from './env.mjs';
import { PREF_PREFIX } from '../core/types.mjs';
import { redactURL } from './http.mjs';
import { toSnapshot } from './snapshot.mjs';
import { openBatchWindow } from './dialogs.mjs';
import { libraryWriteState } from './libraryState.mjs';
import { createManualController, createManualQueue, MANUAL_PREF_DEFAULTS, normalizeManualPrefs, scrubPaths } from './manualQueue.mjs';
import * as textLib from '../core/text.mjs';
import * as idsLib from '../core/ids.mjs';
import { extractTitleCandidates } from '../core/pdfText.mjs';
import { matchFolder } from '../folder/folderMatch.mjs';

const QUEUE_PREF = PREF_PREFIX + 'manual.queueJSON';

function readManualPrefs() {
  const raw = {};
  for (const [key, def] of Object.entries(MANUAL_PREF_DEFAULTS)) {
    let v;
    try { v = Zotero.Prefs.get(PREF_PREFIX + key, true); } catch (e) { v = undefined; }
    raw[key] = typeof v === typeof def ? v : def;
  }
  return normalizeManualPrefs(raw);
}

function homeDir() {
  const { FileUtils } = ChromeUtils.importESModule('resource://gre/modules/FileUtils.sys.mjs');
  return FileUtils.getDir('Home', []).path;
}

function liveItem(entry) {
  const item = Zotero.Items.getByLibraryAndKey(entry.libraryID, entry.itemKey);
  return item && item.isRegularItem() ? item : null;
}

let controller = null;
let observers = [];

/** A changed download folder, claim mode or polling interval takes effect at once (no window reopening). */
function observePrefs(ctl) {
  for (const key of ['manual.downloadDir', 'manual.claimMode', 'manual.pollIntervalMs', 'manual.scanDays']) {
    const name = PREF_PREFIX + key;
    observers.push(Zotero.Prefs.registerObserver(name, () => {
      Promise.resolve(ctl.prefsChanged(key)).catch(logError);
    }, true));
  }
}

/** Plugin shutdown: stop observing and watching. */
export function disposeManual() {
  for (const symbol of observers) {
    try { Zotero.Prefs.unregisterObserver(symbol); } catch (e) { /* already gone */ }
  }
  observers = [];
  if (controller) controller.stopWatching();
  controller = null;
}

/** The one manual-download controller of this session (queue loaded from the preference on first use). */
export function getManual() {
  if (controller) return controller;
  const queue = createManualQueue({
    loadJSON: () => {
      try { return Zotero.Prefs.get(QUEUE_PREF, true) || '[]'; } catch (e) { return '[]'; }
    },
    saveJSON: (json) => Zotero.Prefs.set(QUEUE_PREF, json, true),
  });
  controller = createManualController({
    queue,
    getPrefs: readManualPrefs,
    homeDir,
    IOUtils: globalThis.IOUtils,
    PathUtils: globalThis.PathUtils,
    pdf: getPdf(),
    extractTitleCandidates,
    matchFolder,
    text: textLib,
    ids: idsLib,
    snapshotFor(entry) {
      const item = liveItem(entry);
      return item ? toSnapshot(item, { Zotero }) : null;
    },
    resolveItem(entry) {
      const item = liveItem(entry);
      if (!item || item.deleted) return 'missing';
      const types = Zotero.Attachments.FIND_AVAILABLE_FILE_TYPES;
      return types.some((t) => item.numFileAttachmentsWithContentType(t) > 0) ? 'has-pdf' : null;
    },
    // 'ok' | 'read-only' | 'files-read-only': entries of libraries that do not accept files stop waiting (manualQueue.mjs)
    writeState(entry) {
      return libraryWriteState(entry.libraryID, Zotero);
    },
    async attach(entry, path) {
      const item = liveItem(entry);
      if (!item) throw new Error('item no longer available');
      let title = 'Full Text PDF';
      try { title = Zotero.Prefs.get(PREF_PREFIX + 'attachmentTitle', true) || title; } catch (e) { /* default */ }
      // importFromFile copies; the file in the download folder is never moved, renamed or deleted
      return getImporter().attachLocalFile(item.id, path, { title, onlyIfNoFulltext: true });
    },
    openURL: openExternalURL,
    log,
    // diagnostics for the Debug Output (always on; absolute paths are replaced by <path>, URLs are masked)
    debug: (msg) => {
      try { Zotero.debug('Fulltext Plus manual: ' + redactURL(scrubPaths(msg))); } catch (e) { /* logging must not break a run */ }
    },
    now: () => Date.now(),
    redactURL,
    // same cap as automatic downloads (maxPdfMB)
    maxBytes: () => {
      let mb = 150;
      try { mb = Number(Zotero.Prefs.get(PREF_PREFIX + 'maxPdfMB', true)) || mb; } catch (e) { /* default */ }
      return mb * 1024 * 1024;
    },
  });
  controller.refresh();
  observePrefs(controller);
  return controller;
}

const EMPTY_SNAPSHOT = Object.freeze({
  id: 'manual-queue', kind: 'queue', title: '', total: 0, finished: 0, counts: {}, running: 0, queued: 0,
  isRunning: false, cancelled: false, startedAt: 0, finishedAt: 0, meta: {}, rows: [],
});

/** Tools > Fulltext Plus > Manual download queue: the find-full-text window opened on its manual-download view. */
export async function openManualQueue() {
  const manual = getManual();
  manual.refresh();
  const snap = { ...EMPTY_SNAPSHOT, title: await l10n('fulltext-plus-manual-title') };
  return openBatchWindow({
    kind: 'queue',
    initialTab: 'manual',
    manual,
    getSnapshot: () => snap,
    subscribe(fn) { fn(snap); return () => {}; },
    cancel() {},
    openURL: openExternalURL,
    attachRejected: async () => ({ ok: false }),
    retry: async () => false,
  });
}
