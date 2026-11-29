// Zotero.Item -> ItemSnapshot (DESIGN §5.3). Read-only: nothing here modifies an item.
// Source: item.toJSON app:chrome/content/zotero/xpcom/data/item.js:6008; getAttachments :4256.

const DROP_KEYS = ['tags', 'collections', 'relations', 'version', 'dateAdded', 'dateModified', 'deleted'];

/**
 * @param {any} item Zotero.Item (regular item)
 * @param {{ Zotero: any }} deps
 * @returns {import('../core/types.mjs').ItemSnapshot}
 */
export function toSnapshot(item, { Zotero }) {
  const json = item.toJSON();
  for (const k of DROP_KEYS) delete json[k];
  json.key = item.key;
  json.itemID = item.id;
  json.libraryID = item.libraryID;
  json.title = json.title || '';
  json.creators = Array.isArray(json.creators) ? json.creators : [];

  const attachments = [];
  if (item.isRegularItem()) {
    // getAttachments() excludes trashed attachments unless includeTrashed is passed
    for (const id of item.getAttachments()) {
      let att;
      try { att = Zotero.Items.get(id); } catch (e) { continue; }
      if (!att) continue;
      const aj = att.toJSON();
      attachments.push({
        key: att.key,
        itemID: att.id,
        linkMode: aj.linkMode || '',
        contentType: aj.contentType || att.attachmentContentType || '',
        title: aj.title || '',
        // keep the fragment: it may hold the importer's "#ftp-official" marker (core/rank.mjs)
        url: aj.url || '',
        filename: aj.filename || aj.path || '',
      });
    }
  }
  json._attachments = attachments;
  return json;
}

/** "First author (year)" of an item, or '' when neither is known. */
export function bylineOf(snap) {
  const first = (snap.creators && snap.creators[0]) || null;
  const who = first ? (first.lastName || first.name || '') : '';
  const year = (/\b(1[5-9]|20)\d{2}\b/.exec(snap.date || '') || [''])[0];
  return [who, year && '(' + year + ')'].filter(Boolean).join(' ');
}

/** Short label for result lists: the title first, then "— First author (year)". */
export function describeItem(snap) {
  const title = String(snap.title || '').trim();
  const by = bylineOf(snap);
  if (!title) return by;
  return by ? `${title} — ${by}` : title;
}
