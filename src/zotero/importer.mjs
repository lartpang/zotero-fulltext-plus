// Attachment import (DESIGN §5.3, §2 red line 4).
//   Zotero.Attachments.importFromFile({file, parentItemID, title, contentType, fileBaseName})
//     app:chrome/content/zotero/xpcom/attachments.js:55-185 -- copies the file (moveFile is never passed).
//   Zotero.Attachments.getFileBaseNameFromItem(item, {attachmentTitle}) attachments.js:2380
//   Zotero.getTempDirectory() zotero.js:1089 -> nsIFile (use .path)
// The only files this module ever deletes are the temporary files it wrote itself under
// <Zotero temp dir>/fulltext-plus/. User files (including folder-match sources) are only read.

import { FtpError, ERROR_CODE } from '../core/types.mjs';
import { markOfficialURL } from '../core/rank.mjs';
import { sanitizeStoredURL } from '../core/ids.mjs';
import { libraryWriteState, readOnlyMessage, WRITE_STATE } from './libraryState.mjs';

export const TEMP_SUBDIR = 'fulltext-plus';

/**
 * Thrown (before anything is written) when the parent's library does not allow adding files:
 * `state` is 'read-only' (library.editable false) or 'files-read-only' (library.filesEditable false).
 * Callers turn it into the Fluent message of readOnlyMessage(state) instead of "import failed: <raw error>".
 */
export class ReadOnlyLibrary extends FtpError {
  constructor(state, libraryID) {
    super(ERROR_CODE.READ_ONLY_LIBRARY, readOnlyMessage(state).message);
    this.state = state === WRITE_STATE.FILES_READ_ONLY ? WRITE_STATE.FILES_READ_ONLY : WRITE_STATE.READ_ONLY;
    this.libraryID = libraryID;
  }
}

/** Thrown when the parent item already has a PDF/EPUB at import time. */
export class AlreadyHasFulltext extends FtpError {
  constructor(message) {
    super(ERROR_CODE.INTERNAL, message || 'item already has a full-text attachment');
    this.skipped = true;
  }
}

/**
 * @param {{ Zotero: any, IOUtils: any, PathUtils: any, pdf?: import('../core/types.mjs').PdfAdapter,
 *           attachmentTitle?: () => string }} deps
 */
export function createImporter({ Zotero, IOUtils, PathUtils, pdf, attachmentTitle = () => 'Full Text PDF' }) {
  let counter = 0;

  // Per-parent serial lock (promise chain). "has full text?" check + temp file + import run inside it, so two
  // batches working on the same parent cannot both pass the check before the first attachment is saved.
  // importFromFile() resolves only after the attachment is committed and the parent's child list is reloaded
  // (attachments.js:84-150 -> item.js:2417-2423), so the next holder's hasFulltext() sees it.
  /** @type {Map<number, Promise<void>>} */
  const parentLocks = new Map();

  function withParentLock(parentItemID, fn) {
    const prev = parentLocks.get(parentItemID) || Promise.resolve();
    const run = prev.then(fn);
    const tail = run.then(() => {}, () => {});
    parentLocks.set(parentItemID, tail);
    tail.then(() => { if (parentLocks.get(parentItemID) === tail) parentLocks.delete(parentItemID); });
    return run;
  }

  function tempDir() {
    return PathUtils.join(Zotero.getTempDirectory().path, TEMP_SUBDIR);
  }

  async function writeTemp(bytes) {
    const dir = tempDir();
    await IOUtils.makeDirectory(dir, { createAncestors: true, ignoreExisting: true });
    counter += 1;
    const name = 'ftp-' + Date.now().toString(36) + '-' + counter + '-' + Math.random().toString(36).slice(2, 8) + '.pdf';
    const path = PathUtils.join(dir, name);
    await IOUtils.write(path, bytes);
    return path;
  }

  /** Remove a temp file written by writeTemp(); refuses anything outside our own temp directory. */
  async function removeTemp(path) {
    if (!path) return;
    const dir = tempDir();
    if (PathUtils.parent(path) !== dir) return;
    try {
      await IOUtils.remove(path, { ignoreAbsent: true });
    } catch (e) {
      // Leftovers are cleaned at shutdown (removeAllTemp)
    }
  }

  async function removeAllTemp() {
    try {
      await IOUtils.remove(tempDir(), { recursive: true, ignoreAbsent: true });
    } catch (e) { /* ignore */ }
  }

  function parentOf(parentItemID) {
    const parent = Zotero.Items.get(parentItemID);
    if (!parent || !parent.isRegularItem()) {
      throw new FtpError(ERROR_CODE.INTERNAL, 'parent item ' + parentItemID + ' is not available');
    }
    return parent;
  }

  /** Refuses (ReadOnlyLibrary) when the parent's library is read-only or does not allow file changes. */
  function assertWritable(parent) {
    const state = libraryWriteState(parent.libraryID, Zotero);
    if (state !== WRITE_STATE.OK) throw new ReadOnlyLibrary(state, parent.libraryID);
  }

  /** PDF or EPUB attachment present (same notion of "has full text" as Zotero's own Find Available PDF). */
  function hasFulltext(parent) {
    const types = Zotero.Attachments.FIND_AVAILABLE_FILE_TYPES || ['application/pdf', 'application/epub+zip'];
    return types.some((t) => parent.numFileAttachmentsWithContentType(t) > 0);
  }

  async function importFile(parent, path, { title, sourceURL, fileBaseName, officialFrom }) {
    const base = fileBaseName ||
      Zotero.Attachments.getFileBaseNameFromItem(parent, { attachmentTitle: title || attachmentTitle() });
    const att = await Zotero.Attachments.importFromFile({
      file: path,
      parentItemID: parent.id,
      title: title || attachmentTitle(),
      contentType: 'application/pdf',
      fileBaseName: base,
    });
    if (sourceURL) {
      // Remember where an automatically found file came from; replace-with-official mode uses it to
      // recognise attachments that already come from the publisher's host.
      // When the accepted candidate was official (publisher landing page or an official host), the URL
      // carries a stable "#ftp-official=<source>" fragment: attachments have no `extra` field, and
      // the final host may be a CDN that is not on the official-host list. isOfficialAttachment() reads it.
      // The URL syncs to other members of a group library, so it is reduced to a credential-free form first.
      try {
        const safeURL = sanitizeStoredURL(sourceURL);
        if (!safeURL) return att.id;
        att.setField('url', officialFrom ? markOfficialURL(safeURL, officialFrom) : safeURL);
        await att.saveTx();
      } catch (e) { /* the file is attached; the URL is a convenience */ }
    }
    return att.id;
  }

  /**
   * Import validated PDF bytes as a new child attachment. Never replaces or deletes anything.
   * `officialFrom` (a source id) marks the attachment as coming from an official location, see importFile().
   * `beforeImport(parent)` runs inside the parent lock after the full-text check; it may throw AlreadyHasFulltext.
   * @returns {Promise<number>} attachment item ID
   */
  function attachPdf(parentItemID, bytes, { title, sourceURL, fileBaseName, onlyIfNoFulltext = true, officialFrom, beforeImport } = {}) {
    return withParentLock(parentItemID, async () => {
      const parent = parentOf(parentItemID);
      assertWritable(parent);
      if (onlyIfNoFulltext && hasFulltext(parent)) throw new AlreadyHasFulltext();
      if (beforeImport) await beforeImport(parent);
      const path = await writeTemp(bytes);
      try {
        return await importFile(parent, path, { title, sourceURL, fileBaseName, officialFrom });
      } finally {
        await removeTemp(path);
      }
    });
  }

  /** Copy a user's PDF into Zotero storage; the source file is left untouched. */
  function attachLocalFile(parentItemID, path, { title, onlyIfNoFulltext = false } = {}) {
    return withParentLock(parentItemID, async () => {
      const parent = parentOf(parentItemID);
      assertWritable(parent);
      if (onlyIfNoFulltext && hasFulltext(parent)) throw new AlreadyHasFulltext();
      // importFromFile copies (no moveFile) and applies a valid file name
      return importFile(parent, path, { title });
    });
  }

  /** Cut pages [startIndex, endIndex] (0-based, inclusive) out of a copy of the source PDF and attach them. */
  async function attachSlice(parentItemID, path, startIndex, endIndex, { title, onlyIfNoFulltext = false } = {}) {
    if (!pdf || typeof pdf.slicePages !== 'function') {
      throw new FtpError(ERROR_CODE.VALIDATION_UNAVAILABLE, 'PDF slicing is not available');
    }
    const parent = parentOf(parentItemID);
    assertWritable(parent); // fail before the (slow) slicing; checked again inside the lock below
    if (onlyIfNoFulltext && hasFulltext(parent)) throw new AlreadyHasFulltext();
    const source = await IOUtils.read(path); // read only
    const sliced = await pdf.slicePages(source, startIndex, endIndex);
    // The worker's page deletion assumes a flat page tree; verify the result before importing it
    const expected = endIndex - startIndex + 1;
    const check = await pdf.extractText(sliced, { maxPages: 1 });
    if (check.totalPages !== expected) {
      throw new FtpError(ERROR_CODE.INTERNAL, 'sliced PDF has ' + check.totalPages + ' pages, expected ' + expected);
    }
    // slicing happens outside the lock (slow, no Zotero state); the check, temp file and import run inside it
    return withParentLock(parentItemID, async () => {
      const locked = parentOf(parentItemID);
      assertWritable(locked);
      if (onlyIfNoFulltext && hasFulltext(locked)) throw new AlreadyHasFulltext();
      const tmp = await writeTemp(sliced);
      try {
        const suffix = ' (pp. ' + (startIndex + 1) + '-' + (endIndex + 1) + ')';
        const base = Zotero.Attachments.getFileBaseNameFromItem(locked, { attachmentTitle: title || attachmentTitle() }) + suffix;
        return await importFile(locked, tmp, { title, fileBaseName: base });
      } finally {
        await removeTemp(tmp);
      }
    });
  }

  return { attachPdf, attachLocalFile, attachSlice, removeAllTemp, tempDir, hasFulltext, writeTemp, removeTemp };
}
