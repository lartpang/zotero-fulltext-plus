// Entry point loaded by addon/bootstrap.js (DESIGN §3.2, §5.3).
// startup/shutdown are global (not per window); onMainWindowLoad inserts the Fluent file into each main window.

import { Zotero, setContext, logError, log, batches, getImporter } from './env.mjs';
import { registerMenus, unregisterMenus, PREFS_PANE_ID } from './menus.mjs';
import { closeAllWindows } from './dialogs.mjs';
import { disposeManual } from './manualRunner.mjs';
import { migrateNetworkMode } from './prefs.mjs';
import { createPublicAPI } from './api.mjs';

const FTL_FILE = 'fulltext-plus.ftl';
const PLUGIN_ID = 'fulltext-plus@fulltext-plus.local';

let menuIDs = [];
let prefsPaneID = null;
/** Zotero.FulltextPlus: the API other plugins call (api.mjs). */
let publicAPI = null;

export const FulltextPlus = {
  async startup({ id, version, rootURI, buildId, clock }) {
    setContext({ id, version, rootURI, buildId, clock });

    // before the settings pane exists: the former on/off preference of the citation check becomes 'metadata.networkMode'
    try {
      migrateNetworkMode();
    } catch (e) {
      logError(e);
    }

    try {
      prefsPaneID = await Zotero.PreferencePanes.register({
        pluginID: PLUGIN_ID,
        id: PREFS_PANE_ID,
        src: rootURI + 'content/prefs.xhtml',
        scripts: [rootURI + 'content/prefs.js'],
        stylesheets: [rootURI + 'content/fulltext-plus.css'],
        label: 'Fulltext Plus',
        // monochrome context-fill glyph, like Zotero's own settings sidebar icons
        image: rootURI + 'content/icons/pane.svg',
      });
    } catch (e) {
      logError(e);
    }

    // The Edit > Undo label is formatted with Zotero.ftl (standalone.js:255-262, intl.js:83-93), which only
    // knows Zotero's own files; add ours so the 'fulltext-plus-undo-metadata' action label resolves.
    try {
      Zotero.ftl.addResourceIds([FTL_FILE]);
    } catch (e) {
      logError(e);
    }

    try {
      menuIDs = registerMenus();
    } catch (e) {
      logError(e);
    }
    try {
      publicAPI = createPublicAPI({ version });
      Zotero.FulltextPlus = publicAPI;
    } catch (e) {
      logError(e);
    }
    log('started ' + version + ' (build ' + buildId + ')');
  },

  async shutdown() {
    if (publicAPI && Zotero.FulltextPlus === publicAPI) delete Zotero.FulltextPlus;
    publicAPI = null;
    // Stop everything that is still running; completed work stays as is
    try { batches.cancelAll(); } catch (e) { logError(e); }
    try { closeAllWindows(); } catch (e) { logError(e); }
    try { disposeManual(); } catch (e) { logError(e); }
    try { unregisterMenus(menuIDs); } catch (e) { logError(e); }
    menuIDs = [];
    if (prefsPaneID) {
      try { Zotero.PreferencePanes.unregister(prefsPaneID); } catch (e) { /* already unregistered */ }
      prefsPaneID = null;
    }
    try { Zotero.ftl.removeResourceIds([FTL_FILE]); } catch (e) { /* ignore */ }
    for (const win of Zotero.getMainWindows()) {
      try {
        for (const link of win.document.querySelectorAll('link[rel="localization"][href="' + FTL_FILE + '"]')) link.remove();
      } catch (e) { /* window closing */ }
    }
    // Only our own files below <Zotero temp dir>/fulltext-plus are removed
    try { await getImporter().removeAllTemp(); } catch (e) { logError(e); }
  },

  onMainWindowLoad({ window }) {
    try {
      window.MozXULElement.insertFTLIfNeeded(FTL_FILE);
    } catch (e) {
      logError(e);
    }
  },

  onMainWindowUnload({ window }) {
    // Menus are owned by Zotero.MenuManager and the FTL link dies with the window: nothing to undo
  },
};
