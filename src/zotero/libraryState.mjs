// Write permissions of a library (group libraries can be read-only for the current user, or forbid file changes).
//   Zotero.Libraries.get(libraryID)   app:chrome/content/zotero/xpcom/data/libraries.js:174 (false for an unknown ID)
//   library.editable, library.filesEditable   accessors of Zotero.Library.prototype, data/library.js:214-221
// The deprecated Zotero.Libraries.isEditable / isFilesEditable are not used.
// Unknown libraries count as writable: the save itself then reports whatever is wrong.

import { ERROR_CODE, ITEM_STATUS, MESSAGE_ID } from '../core/types.mjs';

export const WRITE_STATE = Object.freeze({
  OK: 'ok',
  READ_ONLY: 'read-only',               // library.editable is false: nothing in the library can be changed
  FILES_READ_ONLY: 'files-read-only',   // items are editable but library.filesEditable is false: no file can be added
});

/**
 * @param {number} libraryID
 * @param {any} Zotero the Zotero object (injected so the check can run against a fake)
 * @returns {'ok'|'read-only'|'files-read-only'}
 */
export function libraryWriteState(libraryID, Zotero) {
  let library = null;
  try {
    library = Zotero.Libraries.get(libraryID);
  } catch (e) {
    library = null;
  }
  if (!library) return WRITE_STATE.OK;
  if (library.editable === false) return WRITE_STATE.READ_ONLY;
  if (library.filesEditable === false) return WRITE_STATE.FILES_READ_ONLY;
  return WRITE_STATE.OK;
}

/** Can attachments be added to items of this library? (the metadata check only needs `state !== 'read-only'`) */
export function canAttachFiles(libraryID, Zotero) {
  return libraryWriteState(libraryID, Zotero) === WRITE_STATE.OK;
}

/** Fluent message (id + args) telling why a PDF cannot be attached for a non-'ok' state. */
export function readOnlyMessage(state) {
  return {
    messageId: MESSAGE_ID.SKIP_READ_ONLY_LIBRARY,
    messageArgs: { state: state === WRITE_STATE.FILES_READ_ONLY ? WRITE_STATE.FILES_READ_ONLY : WRITE_STATE.READ_ONLY },
    message: state === WRITE_STATE.FILES_READ_ONLY
      ? 'files cannot be added to this library'
      : 'read-only library: PDFs cannot be attached',
  };
}

/**
 * Splits snapshots (anything with `libraryID`) into those whose library accepts new files and those that are blocked.
 * @returns {{ writable: any[], blocked: Array<{ snap: any, state: 'read-only'|'files-read-only' }> }}
 */
export function splitByLibraryWritable(snaps, Zotero) {
  const writable = [];
  const blocked = [];
  const cache = new Map(); // libraryID -> state (a batch usually spans one or two libraries)
  for (const snap of snaps) {
    if (!cache.has(snap.libraryID)) cache.set(snap.libraryID, libraryWriteState(snap.libraryID, Zotero));
    const state = cache.get(snap.libraryID);
    if (state === WRITE_STATE.OK) writable.push(snap);
    else blocked.push({ snap, state });
  }
  return { writable, blocked };
}

/** ItemFindResult for an item that is skipped because its library does not allow attaching files (no network was used). */
export function readOnlyFindResult(itemKey, state) {
  return {
    itemKey,
    status: ITEM_STATUS.SKIPPED,
    attempts: [],
    manualLinks: [],
    durationMs: 0,
    ...readOnlyMessage(state),
  };
}

/** True for the error the importer throws when the library does not allow attaching (see importer.mjs#ReadOnlyLibrary). */
export function isReadOnlyError(e) {
  return !!e && e.code === ERROR_CODE.READ_ONLY_LIBRARY;
}
