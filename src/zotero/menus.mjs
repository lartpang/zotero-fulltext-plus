// Menu entries (DESIGN §7), registered only through Zotero.MenuManager.registerMenu
//   app:chrome/content/zotero/xpcom/pluginAPI/menuManager.js:816-835 (registerMenu/unregisterMenu),
//   targets :31-60, MenuData :80-108. Labels come from Fluent messages with a `.label` attribute.
// Context objects expose `items` (item menu) and `collectionTreeRows` (collection menu); the removed
// single-row accessor of Zotero 10 is never touched. Zotero removes registered menus when the plugin shuts down.

import { Zotero, logError, notify, batches, getContext } from './env.mjs';
import { runFind } from './findRunner.mjs';
import { runMetadataCheck } from './metadataRunner.mjs';
import { runFolderMatch, collectScopeItems } from './folderRunner.mjs';
import { openBatchWindow } from './dialogs.mjs';
import { openManualQueue } from './manualRunner.mjs';
import { collectionItems, hasSubcollections } from './collectionScope.mjs';

const PLUGIN_ID = 'fulltext-plus@fulltext-plus.local';
const MENU_ITEM = 'fulltext-plus-menu-library-item';
const MENU_COLLECTION = 'fulltext-plus-menu-library-collection';
const MENU_TOOLS = 'fulltext-plus-menu-tools';
const PREFS_PANE_ID = 'fulltext-plus-prefs';

function regularItems(context) {
  return (context.items || []).filter((it) => it && it.isRegularItem && it.isRegularItem());
}

function selectedCollection(context) {
  const rows = context.collectionTreeRows;
  if (Array.isArray(rows)) {
    if (rows.length !== 1) return null;
    const row = rows[0];
    return row && row.isCollection && row.isCollection() ? row.ref : null;
  }
  // Zotero 8/9 (untested, inferred from the developer notes): the menu context may lack the plural rows
  // that Zotero 10 provides. Ask the pane for the selected collections instead; never read the singular
  // accessor, which throws in Zotero 10.
  try {
    const pane = Zotero.getActiveZoteroPane();
    const cols = pane && typeof pane.getSelectedCollections === 'function' ? pane.getSelectedCollections() : [];
    return Array.isArray(cols) && cols.length === 1 ? cols[0] : null;
  } catch (e) {
    return null;
  }
}

/**
 * Two menu items for one collection action: own items only, and with every nested subcollection
 * (the latter visible only when the collection has subcollections).
 */
function collectionActions(l10nID, recursiveL10nID, run) {
  return [
    {
      menuType: 'menuitem',
      l10nID,
      onCommand: guarded(async (event, context) => {
        const c = selectedCollection(context);
        if (c) await run(c, false);
      }),
    },
    {
      menuType: 'menuitem',
      l10nID: recursiveL10nID,
      onShowing: (event, context) => context.setVisible(hasSubcollections(selectedCollection(context))),
      onCommand: guarded(async (event, context) => {
        const c = selectedCollection(context);
        if (c) await run(c, true);
      }),
    },
  ];
}

function guarded(fn) {
  return async (event, context) => {
    try {
      await fn(event, context);
    } catch (e) {
      logError(e);
      notify('fulltext-plus-notify-title', 'fulltext-plus-notify-error', { error: String(e && e.message || e) });
    }
  };
}

function showLastResult() {
  // only the find-full-text panel can be shown again; citation checks and folder matching live in their own windows
  const last = batches.lastFindResult();
  if (last) {
    openBatchWindow(last.io);
  } else {
    notify('fulltext-plus-notify-title', 'fulltext-plus-notify-no-last-result');
  }
}

function cancelRunning() {
  const n = batches.cancelAll();
  notify('fulltext-plus-notify-title', n ? 'fulltext-plus-notify-cancelled' : 'fulltext-plus-notify-nothing-running', { count: n });
}

export function openSettings() {
  // The ZoteroPane variant is deprecated (zoteroPane.js:4988 warns and forwards here)
  Zotero.Utilities.Internal.openPreferences(PREFS_PANE_ID);
}

/** @returns {string[]} registered menu IDs */
export function registerMenus() {
  const ids = [];
  // Feature check: the plugin accepts any Zotero 10.x, so a later minor release must not break startup.
  if (!Zotero.MenuManager || typeof Zotero.MenuManager.registerMenu !== 'function') {
    logError(new Error('Fulltext Plus: Zotero.MenuManager.registerMenu is not available in this Zotero version; menus are not added'));
    return ids;
  }
  const reg = (opts) => {
    let id = null;
    try {
      id = Zotero.MenuManager.registerMenu({ pluginID: PLUGIN_ID, ...opts });
    } catch (e) {
      logError(e);
    }
    if (id) ids.push(id);
    else logError(new Error('Fulltext Plus: menu ' + opts.menuID + ' was rejected by MenuManager'));
  };
  // MenuData.icon (menuManager.js:84-90, :467-476): a 16x16 SVG with fill="context-fill" follows hover and dark
  // mode, so the settings-sidebar glyph serves for both themes in the context menus (XUL popups).
  // The macOS menu bar is a native menu: it draws the icon without context paint, so a context-fill glyph is
  // invisible there. The Tools menu therefore gets fixed-colour copies, light and dark (MenuData.darkIcon).
  const { rootURI } = getContext();
  const rootIcon = rootURI ? { icon: rootURI + 'content/icons/pane.svg' } : {};
  const menubarIcon = rootURI
    ? { icon: rootURI + 'content/icons/menu-light.svg', darkIcon: rootURI + 'content/icons/menu-dark.svg' }
    : {};

  reg({
    menuID: MENU_ITEM,
    target: 'main/library/item',
    menus: [{
      menuType: 'submenu',
      l10nID: 'fulltext-plus-menu-root',
      ...rootIcon,
      onShowing: (event, context) => context.setVisible(regularItems(context).length > 0),
      menus: [
        {
          menuType: 'menuitem',
          l10nID: 'fulltext-plus-menu-find',
          onCommand: guarded((event, context) => runFind(regularItems(context), { mode: 'missing-only' })),
        },
        {
          menuType: 'menuitem',
          l10nID: 'fulltext-plus-menu-replace-official',
          onCommand: guarded((event, context) => runFind(regularItems(context), { mode: 'replace-with-official' })),
        },
        {
          menuType: 'menuitem',
          l10nID: 'fulltext-plus-menu-check-metadata',
          onCommand: guarded((event, context) => runMetadataCheck(regularItems(context))),
        },
      ],
    }],
  });

  reg({
    menuID: MENU_COLLECTION,
    target: 'main/library/collection',
    menus: [{
      menuType: 'submenu',
      l10nID: 'fulltext-plus-menu-root',
      ...rootIcon,
      onShowing: (event, context) => context.setVisible(!!selectedCollection(context)),
      // Each action comes in two scopes: this collection only, and this collection with all nested
      // subcollections. The second entry is shown only when the collection has subcollections.
      menus: [
        ...collectionActions('fulltext-plus-menu-find-collection', 'fulltext-plus-menu-find-collection-recursive',
          (c, recursive) => runFind(collectionItems(c, { recursive }), { mode: 'missing-only' })),
        ...collectionActions('fulltext-plus-menu-check-metadata-collection', 'fulltext-plus-menu-check-metadata-collection-recursive',
          (c, recursive) => runMetadataCheck(collectionItems(c, { recursive }))),
        ...collectionActions('fulltext-plus-menu-folder-collection', 'fulltext-plus-menu-folder-collection-recursive',
          async (c, recursive) =>
          runFolderMatch({ items: await collectScopeItems({ collection: c, recursive }) })),
      ],
    }],
  });

  reg({
    menuID: MENU_TOOLS,
    target: 'main/menubar/tools',
    menus: [{
      menuType: 'submenu',
      l10nID: 'fulltext-plus-menu-root',
      ...menubarIcon,
      menus: [
        {
          menuType: 'menuitem',
          l10nID: 'fulltext-plus-menu-folder',
          onCommand: guarded(async () => runFolderMatch({ items: await collectScopeItems() })),
        },
        { menuType: 'menuitem', l10nID: 'fulltext-plus-menu-show-last', onCommand: guarded(showLastResult) },
        { menuType: 'menuitem', l10nID: 'fulltext-plus-menu-manual-queue', onCommand: guarded(openManualQueue) },
        { menuType: 'menuitem', l10nID: 'fulltext-plus-menu-cancel', onCommand: guarded(cancelRunning) },
        { menuType: 'menuitem', l10nID: 'fulltext-plus-menu-settings', onCommand: guarded(openSettings) },
      ],
    }],
  });

  return ids;
}

export function unregisterMenus(ids) {
  for (const id of ids) {
    try {
      Zotero.MenuManager.unregisterMenu(id);
    } catch (e) { /* already gone */ }
  }
}

export { PREFS_PANE_ID };
