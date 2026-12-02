<p align="center">
  <img src="addon/content/icons/icon.svg" width="112" height="112" alt="Fulltext Plus logo">
</p>

<h1 align="center">Fulltext Plus</h1>

<p align="center">
  <a href="https://zotero-chinese.com/plugins/"><img src="https://zotero-chinese.com/badges/listed.svg" alt="Zotero 中文社区 · 已收录"></a>
</p>

<p align="center">
  English · <a href="README.zh-CN.md">简体中文</a>
</p>

Fulltext Plus is a Zotero plugin. It is tested on Zotero 10. It installs on Zotero 8 and 9, but it is not tested there. It improves Zotero's "Find Available PDF".

- It searches many items at the same time.
- Every request has a real timeout. One slow site does not block the whole batch.
- It checks and fixes citation metadata.
- It attaches PDFs that you download yourself.

## Features

### Find full text

- It keeps Zotero's own sources: the DOI page, the URL field, Zotero's open-access service, and your custom resolvers in `extensions.zotero.findPDFs.resolvers`.
- It adds new sources: ACL Anthology (by ID or by title), arXiv, OpenAlex, Unpaywall, and `citation_pdf_url` on DOI landing pages.
- Concurrency control:
  - You set how many items run at the same time.
  - You set the number of parallel requests and the minimum interval for each site.
  - Every request has a timeout. When it expires, the request stops. You can cancel a whole batch at any time.
- You can turn sources on or off. You can drag them to change their order.
- The official version comes first. For example, ACL papers come from aclanthology.org, not from arXiv or a repository copy.
- Before it attaches a PDF, the plugin checks the title on the first page. If the title does not match, it does not attach the file.
- "Add Official Version (Add Only)" adds the official PDF to an item that only has a preprint. It keeps the old attachment.

### Manual download

- Some items hit a bot check or a paywall. They go to the "Manual download" queue.
- Click "Open" on a row. The paper page opens in your default browser.
- The plugin watches your download folder. When a new PDF arrives, it reads the title, DOI, and arXiv ID on the first page. Then it attaches the file to the matching item in the queue.
- If the match is not certain, the row shows "To confirm".
- You can also drag a PDF onto a row to attach it to that item.
- The queue is saved. You can continue after you restart Zotero.

### Citation metadata check

There are 13 rules. They cover these common problems:

- A missing DOI, or a wrong DOI (for example, a book that has the DOI of a book review).
- An arXiv paper with the wrong item type.
- A conference paper saved as a journal article (ICWSM, LREC, CLEF working notes, ACL, and others).
- A dataset, web page, or thesis with the wrong item type.
- A missing conference name.
- A preprint that is now published.

The rules only make suggestions. Nothing is written until you select and confirm a suggestion. You can undo a change. Old values that are replaced go to the Extra field.

Some rules need the network. Before the first online check, the window asks and lists what it would send:

- Crossref: the title and the last name of the first author.
- OpenAlex: the title.
- doi.org: the DOI.
- arXiv: the arXiv ID.

You can choose "Check online" or "Check offline only". Nothing is sent before you choose. If you tick "Remember my choice", the window does not ask again. You can change this in Settings, or with "Ask me each time" in the window.

### Attach from a folder

Choose a folder. The plugin reads the first page of each PDF and matches the file to an item. You confirm, and then it attaches the files. It finds whole proceedings volumes and cuts out the right page range. It only reads the source files. It never moves or changes them.

## Privacy and safety

- When a page shows a bot check, the plugin marks the item "Needs manual download". You finish the check in your own browser.
- It does not read browser cookies or history.
- It does not delete items or attachments.
- Your contact email and API key stay in Zotero's local preferences.
- The plugin's own log lines show only the purpose, the host name and the status of a request. They never show a path, a query string or an email.
- Requests to public metadata services (Crossref, OpenAlex, Unpaywall, arXiv, dblp, and the DOI record and handle at doi.org) are sent without Zotero's cookies. Publisher pages and PDF downloads keep the cookies, because an institutional login may need them.
- Crossref and OpenAlex get your contact email in the `User-Agent` header, not in the web address. Unpaywall only accepts it in the web address (`email=`).
- The manual download queue and the copied list keep the DOI link, or a link without signatures and tokens. The original link is only in memory, for the current session. It is used to open the page.

## Usage

The plugin adds menus in three places.

- **Right-click an item → Fulltext Plus**: Find Full Text (Enhanced), Add Official Version (Add Only), Check Citation Metadata…
- **Right-click a collection → Fulltext Plus**: Find Full Text for This Collection, Check Citation Metadata in This Collection…, Attach PDFs from a Folder to This Collection…
  - If the collection has subcollections, each action has a second version: "… and All Subcollections". It covers every nested level. An item that is in several subcollections is processed once. Items and collections in the trash are not included.
  - The version without "and All Subcollections" only covers items that are directly in the collection.
- **Tools → Fulltext Plus**: Attach PDFs from a Folder…, Manual Download Queue…, Show Last Find-Full-Text Result, Cancel Running Tasks, Settings…

In Settings → Fulltext Plus you can change:

- which sources are on, and their order;
- the request rate for each site;
- timeouts;
- title match thresholds;
- the contact email for Unpaywall;
- the OpenAlex API key;
- what the citation check does about the network (ask first, check online, check offline only);
- the download folder for manual downloads;
- the claim mode (automatic or ask).

## For other plugins

While Fulltext Plus runs, other plugins can start a full-text search through `Zotero.FulltextPlus` (API version 1). Cite Check uses it for "Get Full Text".

```js
const ftp = Zotero.FulltextPlus;
if (ftp && ftp.apiVersion >= 1) {
  const { results, counts } = await ftp.findFulltext(items, { showWindow: true, onProgress: ({ done, total }) => {} });
  // results: [{ itemKey, itemID, status, attachmentID, source, host, message }]
}
```

- It runs like "Find Full Text" on these items: missing-only, with your sources, limits and timeouts, and the title check. Failures go to the manual-download queue.
- `showWindow: false` hides the batch window. The calling plugin then shows its own progress.
- Nothing is replaced or deleted.
- Statuses: `success`, `none`, `timeout`, `needs-manual`, `mismatch`, `failed`, `skipped`, `cancelled`.

## Known limits and possible behavior

### Find full text

- **Zotero's own sources are not rate-limited.** Zotero sends these requests itself (DOI page, URL field, open-access service, custom resolvers). The plugin's rate settings do not apply to them. After a timeout, the plugin stops waiting, but the request may still finish in the background. The same is true for PDF text extraction and Zotero translators.
- **Some bot checks are not detected.** The plugin detects bot-check pages by their content. It may miss rare or image-only checks. Then the item shows "Not available" or "not a PDF" instead of "Needs manual download".
- **The title check can be wrong.** It compares the text on the first page of the PDF. It may report "Title mismatch" or "cannot check" for scanned PDFs, PDFs that start with a cover or copyright page, and very short titles (two or three words). If the file is correct, use "Attach Anyway…".
- **Attachment URLs:**
  - The URL field stores the address that the source published. It does not store the address after redirects.
  - Before saving, the plugin removes tokens and signatures from the query string. If any other parameter is unknown, it removes the whole query string. So a few URLs may be incomplete.
  - Tokens inside the path (for example `/token/abc/file.pdf`) are not detected.
  - Official attachments end with `#ftp-official=<source>`. "Add Official Version" uses this mark to find official PDFs that are already attached. Do not remove it.
- **Zotero's debug output.** Zotero writes the full address of every request to its debug output. The plugin cannot stop this. When the debug output is on, the log can contain:
  - your email, in the `email=` part of Unpaywall requests;
  - the titles that were searched for (Crossref, OpenAlex, dblp);
  - download addresses, which can hold signatures.

  Delete these lines before you share a debug log. The plugin keeps what it can out of the address: your email goes to Crossref and OpenAlex in the `User-Agent` header, and an OpenAlex API key is removed from the log by Zotero.
- **Read-only group libraries.**
  - If you cannot edit a group library, or the group does not allow file changes, the plugin does not search for its items and does not attach PDFs. The result is "skipped" with the reason. These items do not go to the manual download queue.
  - When you attach PDFs from a folder, these items show "read-only library" and cannot be selected.
  - The citation check shows suggestions for libraries you cannot edit, but you cannot apply them.

### Manual download

- **Download folder and permissions.** Your browser must save files to the folder that the plugin watches (default: `~/Downloads`). On macOS, the first read of this folder may show a permission prompt. If you denied it, allow Zotero in System Settings → Privacy & Security → Files and Folders.
- **Which files count.** The plugin only uses PDFs downloaded after the item joined the queue (minus 10 minutes). It looks back at most 14 days. You can change this in Settings. For older files, click "Scan Download Folder", or drag the file onto the row.
- **When it attaches automatically.** If the match is only a DOI or arXiv ID on the first page, the title must also match roughly. Otherwise the row shows "To confirm". This stops a paper that only cites a DOI in its references from being attached to the wrong item.
- **Files in debug logs.** Debug output uses numbers for files. It does not show file names or paths.

### Citation metadata check

- **Suggestions only.** The rules never write anything by themselves. "Missing conference name" and "Preprint is published" only report the problem when there is no evidence. The second one is never selected by default.
- **Only one of two conflicting changes is written.** If you select two suggestions that conflict (for example, two different item types), only the one with higher confidence is written. The other one shows "skipped (conflict)".
- **Undo covers metadata only.** Undo reverts metadata changes. It does not remove attachments that the plugin added. Remove them by hand.

### Attach from a folder

- **Whole volumes.** The plugin can only detect a proceedings volume if at least one of its papers is already in your library. It finds the table of contents with simple rules.
- **Page count check.** The plugin checks the page count of each cut-out paper. If the count is wrong, it does not attach the file.

### Versions and compatibility

The plugin installs on Zotero 8.0 to 10.x (`strict_min_version` is `8.0`, `strict_max_version` is `10.*`). Only Zotero 10.0.9 is tested. The other rows come from the official Zotero 7–10 developer notes. They are not tested.

| Zotero version | Status | Notes |
|---|---|---|
| 7.x and older | Not supported. It does not install. | There is no plugin menu API. `Zotero.MenuManager` starts in Zotero 8, so the plugin has no menus. Zotero 7 uses Firefox 115, which has no `light-dark()` for the colors. |
| 8.x, 9.x | Installs. **Not tested.** | Both use Firefox 140, like Zotero 10. The Zotero 9 notes list no developer changes. From the docs, the main features should work, with these differences: |
| | | • **No undo.** `saveTx({ undoAction })` is new in Zotero 10. Metadata changes are written, but Edit → Undo cannot revert them. |
| | | • **Collection menu.** Zotero 10 gives `collectionTreeRows` in the menu context. If 8 or 9 does not, the plugin uses `ZoteroPane.getSelectedCollections()` instead. If that also fails, Fulltext Plus does not appear when you right-click a collection. |
| | | • **Tools → Attach PDFs from a Folder….** `getSelectedLibraryIDs()` is new in Zotero 10. On 8 and 9, the match scope is always My Library, not the selected group library. |
| | | • **Undo menu label.** `Zotero.ftl.addResourceIds` may not exist. The plugin ignores this error. Startup is not affected. |
| 10.0.9 | **Tested.** | Everything works as described here. |
| Later 10.x | Installs. Not tested. | PDF title checks use internal functions of the PDF worker. If they change, PDFs show "cannot check". If the menu API changes, menus may not appear. The plugin logs an error and does not crash. |
| 11 and later | Disabled. | A new compatible release is needed. |

If you use the plugin on Zotero 8 or 9, please report how it works.

### Versions and updates
- **Local builds do not update automatically.** Only builds from GitHub Releases update automatically. Packages from `node scripts/build.mjs` do not.

## License

[AGPL-3.0-or-later](LICENSE)
