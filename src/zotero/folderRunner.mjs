// Orchestrates "attach PDFs from a folder" (DESIGN §8.4). Source files are only ever READ
// (IOUtils.getChildren / stat / read); attaching copies them into Zotero storage (importFromFile, no move),
// and slices of whole-volume PDFs are cut from an in-memory copy.

import { Zotero, log, logError, l10n, notify, batches, getPdf, getImporter, openExternalURL } from './env.mjs';
import { readRawPrefs } from './prefs.mjs';
import { toSnapshot, describeItem } from './snapshot.mjs';
import { openFolderMatch } from './dialogs.mjs';
import { splitByLibraryWritable, readOnlyMessage, isReadOnlyError } from './libraryState.mjs';
import { collectionItems } from './collectionScope.mjs';
import { ITEM_STATUS, PREF_PREFIX } from '../core/types.mjs';
import * as textLib from '../core/text.mjs';
import * as idsLib from '../core/ids.mjs';
import { createCancelController } from '../core/cancel.mjs';
import { runPool } from '../core/pool.mjs';
import { extractTitleCandidates } from '../core/pdfText.mjs';
import { matchFolder, needsFullText } from '../folder/folderMatch.mjs';

const MAX_FILES = 3000;
const ANALYSIS_CONCURRENCY = 2;

async function listPdfs(dir, recursive, out = []) {
  if (out.length >= MAX_FILES) return out;
  let children;
  try {
    children = await IOUtils.getChildren(dir);
  } catch (e) {
    return out;
  }
  children.sort();
  for (const path of children) {
    if (out.length >= MAX_FILES) break;
    const name = PathUtils.filename(path);
    if (name.startsWith('.')) continue;
    let st;
    try { st = await IOUtils.stat(path); } catch (e) { continue; }
    if (st.type === 'directory') {
      if (recursive) await listPdfs(path, recursive, out);
    } else if (/\.pdf$/i.test(name)) {
      out.push({ path, size: st.size });
    }
  }
  return out;
}

async function pickFolder(lastDir) {
  const { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
  const fp = new FilePicker();
  fp.init(Zotero.getMainWindow(), await l10n('fulltext-plus-folder-pick-title'), fp.modeGetFolder);
  if (lastDir) fp.displayDirectory = lastDir;
  const rc = await fp.show();
  if (rc !== fp.returnOK) return null;
  return fp.file;
}

/**
 * Items the matcher may assign files to: regular items of a collection (optionally with all nested
 * subcollections), or of the selected library.
 * @returns {any[]}
 */
export async function collectScopeItems({ collection, recursive = false } = {}) {
  if (collection) return collectionItems(collection, { recursive });
  const pane = Zotero.getActiveZoteroPane();
  // getSelectedLibraryIDs is new in Zotero 10; on Zotero 8/9 fall back to "My Library".
  const libs = pane && typeof pane.getSelectedLibraryIDs === 'function' ? pane.getSelectedLibraryIDs() : [];
  const libraryID = libs.length ? libs[0] : Zotero.Libraries.userLibraryID;
  const all = await Zotero.Items.getAll(libraryID, true);
  return all.filter((it) => it.isRegularItem());
}

/**
 * @param {{ items: any[] }} scope Zotero.Item objects that files may be matched to
 */
export async function runFolderMatch({ items: zItems }) {
  const regular = (zItems || []).filter((it) => it && it.isRegularItem());
  if (!regular.length) return null;

  const raw = await readRawPrefs();
  const dir = await pickFolder(raw['folder.lastDir']);
  if (!dir) return null;
  Zotero.Prefs.set(PREF_PREFIX + 'folder.lastDir', dir, true);

  const files = await listPdfs(dir, !!raw['folder.recursive']);
  if (!files.length) {
    notify('fulltext-plus-notify-title', 'fulltext-plus-notify-folder-empty');
    return null;
  }

  const volumeMinPages = raw['folder.volumeMinPages'];
  const pdf = getPdf();
  const importer = getImporter();
  const attachmentTitle = raw.attachmentTitle || 'Full Text PDF';
  const snaps = new Map();
  for (const it of regular) snaps.set(it.key, toSnapshot(it, { Zotero }));
  // libraryID -> 'read-only' | 'files-read-only' for libraries that do not allow attaching files
  const libraryStates = new Map();
  for (const { snap, state } of splitByLibraryWritable([...snaps.values()], Zotero).blocked) libraryStates.set(snap.libraryID, state);

  const batch = batches.create({
    kind: 'folder',
    title: await l10n('fulltext-plus-folder-heading'),
    rows: files.map((f) => ({ key: f.path, title: PathUtils.filename(f.path) })),
  });
  const controller = createCancelController();
  batch.setCancelHandler(() => controller.abort());
  const infos = [];

  async function analyse(file) {
    const started = Date.now();
    batch.update(file.path, { status: 'running' });
    try {
      let bytes = await IOUtils.read(file.path);
      const first = await pdf.extractText(bytes, { maxPages: 2, signal: controller.signal });
      let recognizer = null;
      if (typeof pdf.getRecognizerData === 'function') {
        try { recognizer = await pdf.getRecognizerData(bytes, { signal: controller.signal }); } catch (e) { recognizer = null; }
      }
      const info = {
        path: file.path,
        fileName: PathUtils.filename(file.path),
        size: file.size,
        totalPages: first.totalPages,
        pages: first.pages,
        fullTextExtracted: first.pages.length >= first.totalPages,
        pdfMetadata: (recognizer && recognizer.metadata) || {},
        titleCandidates: recognizer ? extractTitleCandidates(recognizer) : [],
      };
      if (!info.fullTextExtracted && needsFullText(info, { volumeMinPages })) {
        const all = await pdf.extractText(bytes, { signal: controller.signal });
        info.pages = all.pages;
        info.fullTextExtracted = true;
      }
      bytes = null;
      infos.push(info);
      batch.update(file.path, { status: ITEM_STATUS.SUCCESS, elapsedMs: Date.now() - started });
    } catch (e) {
      if (controller.signal.aborted) throw e;
      batch.update(file.path, { status: ITEM_STATUS.FAILED, message: String(e && e.message || e), elapsedMs: Date.now() - started });
      failedCount++;
    }
    readDone++;
    setReadPhase();
  }

  let readDone = 0;
  let failedCount = 0;
  const setReadPhase = () => batch.setMeta({
    phaseId: 'fulltext-plus-phase-reading', phaseArgs: { done: readDone, total: files.length }, done: readDone, total: files.length,
  });
  setReadPhase();

  let result = null;
  const resultListeners = new Set();
  let cancelApply = false;

  (async () => {
    let matches = [];
    try {
      await runPool(files.map((f) => () => analyse(f)), {
        concurrency: ANALYSIS_CONCURRENCY, signal: controller.signal,
      });
      const cancelled = controller.signal.aborted;
      if (cancelled) {
        for (const f of files) {
          const row = batch.get(f.path);
          if (row && (row.status === 'queued' || row.status === 'running')) batch.update(f.path, { status: ITEM_STATUS.CANCELLED });
        }
      }
      // after a cancellation the files read so far are still matched
      matches = matchFolder(infos, [...snaps.values()], {
        deps: { text: textLib, ids: idsLib }, volumeMinPages,
      });
      batch.setMeta(cancelled
        ? { summaryId: 'fulltext-plus-summary-folder-read-cancelled', summaryArgs: { done: readDone, total: files.length } }
        : { summaryId: 'fulltext-plus-summary-folder-read', summaryArgs: { files: files.length, failed: failedCount } });
    } catch (e) {
      logError(e);
      batch.setMeta({ summaryId: 'fulltext-plus-summary-folder-read', summaryArgs: { files: files.length, failed: failedCount } });
    } finally {
      const infoByPath = new Map(infos.map((i) => [i.path, i]));
      result = {
        matches: matches.map((m) => ({
          ...m,
          fileName: infoByPath.has(m.path) ? infoByPath.get(m.path).fileName : PathUtils.filename(m.path),
          totalPages: infoByPath.has(m.path) ? infoByPath.get(m.path).totalPages : 0,
        })),
      };
      for (const fn of [...resultListeners]) {
        try { fn(result); } catch (e) { /* window closed */ }
      }
      batch.finish();
    }
  })();

  // The window opens at once with the progress panel; the match table arrives through subscribeResult()
  openFolderMatch({
    kind: 'folder',
    onWindowRegistered: () => batch.windowOpened(),
    onWindowClosed: () => batch.windowClosed(),
    folder: dir,
    items: [...snaps.values()].map((s) => ({
      key: s.key, itemID: s.itemID, label: describeItem(s),
      hasPdf: s._attachments.some((a) => a.contentType === 'application/pdf'),
      // 'read-only' | 'files-read-only' | '' : the match table flags these items and leaves them unticked
      readOnly: libraryStates.get(s.libraryID) || '',
    })),
    subscribe: (fn) => batch.subscribe(fn),
    cancel: () => batch.cancel(),
    isRunning: () => batch.running,
    subscribeResult(fn) {
      resultListeners.add(fn);
      if (result) fn(result);
      return () => resultListeners.delete(fn);
    },
    cancelApply: () => { cancelApply = true; },
    /**
     * @param {Array<{ path: string, itemKey: string, kind: 'file'|'slice', startIndex?: number, endIndex?: number }>} selections
     */
    async apply(selections, onEach) {
      cancelApply = false;
      const results = [];
      for (let i = 0; i < selections.length; i++) {
        if (cancelApply) break; // the remaining files stay unattached
        const sel = selections[i];
        const snap = snaps.get(sel.itemKey);
        const out = { path: sel.path, itemKey: sel.itemKey, kind: sel.kind, startIndex: sel.startIndex, endIndex: sel.endIndex, ok: false, message: '' };
        if (!snap) {
          out.message = 'unknown item';
        } else {
          try {
            out.attachmentID = sel.kind === 'slice'
              ? await importer.attachSlice(snap.itemID, sel.path, sel.startIndex, sel.endIndex, { title: attachmentTitle })
              : await importer.attachLocalFile(snap.itemID, sel.path, { title: attachmentTitle });
            out.ok = true;
          } catch (e) {
            if (isReadOnlyError(e)) {
              // a library that does not allow attaching files: a clear message instead of the raw import error
              const m = readOnlyMessage(e.state);
              out.readOnly = e.state;
              out.message = await l10n(m.messageId, m.messageArgs);
            } else {
              logError(e);
              out.message = String(e && e.message || e);
            }
          }
        }
        results.push(out);
        if (onEach) {
          try { onEach(i, out); } catch (e) { /* the window may have been closed */ }
        }
      }
      log('folder attach: ' + results.filter((r) => r.ok).length + '/' + results.length + ' attached');
      return results;
    },
    openURL: (url) => openExternalURL(url),
  });

  return batch;
}
