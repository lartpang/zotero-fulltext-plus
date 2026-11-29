// SchemaInfo over Zotero.ItemTypes / Zotero.ItemFields (DESIGN §5.3).
// Source: app:chrome/content/zotero/xpcom/data/cachedTypes.js:77,98; data/itemFields.js:113,129,170,273,306.

/**
 * @param {{ Zotero: any }} deps
 * @returns {import('../core/types.mjs').SchemaInfo}
 */
export function createZoteroSchema({ Zotero }) {
  const typeID = (name) => {
    try { return Zotero.ItemTypes.getID(name) || 0; } catch (e) { return 0; }
  };
  const fieldID = (name) => {
    try { return Zotero.ItemFields.getID(name) || 0; } catch (e) { return 0; }
  };

  function isValidType(itemType) {
    return !!typeID(itemType);
  }

  function isValidField(itemType, field) {
    const t = typeID(itemType);
    const f = fieldID(field);
    if (!t || !f) return false;
    return !!Zotero.ItemFields.isValidForType(f, t);
  }

  // Mirrors Zotero.Item#setType: a field that is also valid in the new type is kept as is; otherwise it moves
  // through its base field (journalArticle.publicationTitle -> conferencePaper.proceedingsTitle).
  function mapField(fromType, field, toType) {
    const from = typeID(fromType);
    const to = typeID(toType);
    const f = fieldID(field);
    if (!from || !to || !f) return null;
    if (Zotero.ItemFields.isValidForType(f, to)) return Zotero.ItemFields.getName(f) || field;
    try {
      const base = Zotero.ItemFields.getBaseIDFromTypeAndField(from, f);
      if (!base) return null;
      const mapped = Zotero.ItemFields.getFieldIDFromTypeAndBase(to, base);
      return mapped ? Zotero.ItemFields.getName(mapped) : null;
    } catch (e) {
      return null;
    }
  }

  return { isValidType, isValidField, mapField };
}
