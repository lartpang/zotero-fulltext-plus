// Which items a collection action covers: the collection's own items, or those of its whole subtree.
// Uses only Zotero.Collection#getChildItems / #getChildCollections (app:chrome/content/zotero/xpcom/data/
// collection.js:230 and :205); both leave out trashed objects by default.

/** True when the collection has at least one (non-trashed) subcollection. */
export function hasSubcollections(collection) {
  try {
    return !!collection && collection.getChildCollections().length > 0;
  } catch (e) {
    return false;
  }
}

/**
 * Regular items of a collection, optionally including every nested subcollection.
 * Items that sit in several collections of the subtree are returned once, in first-seen order
 * (the collection's own items first, then depth-first through the subcollections).
 * @param {any} collection Zotero.Collection
 * @param {{ recursive?: boolean }} [opts]
 * @returns {any[]} Zotero.Item objects
 */
export function collectionItems(collection, { recursive = false } = {}) {
  if (!collection) return [];
  const out = [];
  const seenItems = new Set();
  const seenCollections = new Set();
  const visit = (c) => {
    const cid = c.id ?? c.key ?? c;
    if (seenCollections.has(cid)) return; // defensive: never loop on a malformed tree
    seenCollections.add(cid);
    for (const it of c.getChildItems()) {
      if (!it || !it.isRegularItem || !it.isRegularItem()) continue;
      if (seenItems.has(it.id)) continue;
      seenItems.add(it.id);
      out.push(it);
    }
    if (!recursive) return;
    for (const sub of c.getChildCollections()) visit(sub);
  };
  visit(collection);
  return out;
}
