// Opens the plugin's non-modal windows (DESIGN §5.3 dialogs.mjs).
//   window.openDialog(url, name, features, io)  -- same pattern as app:chrome/content/zotero/zoteroPane.js:1537
// `io` is a plain object holding data snapshots and callbacks; the window reads it from window.arguments[0].
// Windows register themselves (io.registerWindow) so shutdown can close the ones from an old build.

import { Zotero, getContext } from './env.mjs';

const FEATURES = 'chrome,dialog=no,resizable,centerscreen';
const openWindows = new Set();

function dialogURL(name) {
  return 'chrome://ftplus' + getContext().buildId + '/content/' + name + '.xhtml';
}

function open(name, io) {
  const mainWin = Zotero.getMainWindow();
  if (!mainWin) throw new Error('Fulltext Plus: no main window to open a dialog from');
  // Runners may set io.onWindowRegistered / io.onWindowClosed to follow their windows (batch registry pruning)
  io.registerWindow = (win) => {
    if (openWindows.has(win)) return;
    openWindows.add(win);
    if (typeof io.onWindowRegistered === 'function') io.onWindowRegistered(win);
  };
  io.windowClosed = (win) => {
    if (!openWindows.delete(win)) return;
    if (typeof io.onWindowClosed === 'function') io.onWindowClosed(win);
  };
  io.wrappedJSObject = io;
  return mainWin.openDialog(dialogURL(name), '', FEATURES, io);
}

export function openBatchWindow(io) {
  return open('batch', io);
}

export function openMetadataReview(io) {
  return open('metadata-review', io);
}

export function openFolderMatch(io) {
  return open('folder-match', io);
}

export function openWindowCount() {
  return openWindows.size;
}

/** Close every window this build opened (plugin shutdown / upgrade). */
export function closeAllWindows() {
  for (const win of Array.from(openWindows)) {
    try { win.close(); } catch (e) { /* already closed */ }
  }
  openWindows.clear();
}
