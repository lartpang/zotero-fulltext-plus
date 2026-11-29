// Fulltext Plus — W2: Zotero item-type/field oracle built from a JSON dump of the Zotero schema.
// Pure module (no host objects). In Zotero the same SchemaInfo interface is implemented by src/zotero/schema.mjs.

/** @typedef {import('../core/types.mjs').SchemaInfo} SchemaInfo */

/**
 * Build a SchemaInfo from test/fixtures/zotero_schema_fields.json
 * ({ itemTypes: { <type>: { fields: [{ field, baseField? }] } } }).
 *
 * mapField(fromType, field, toType): the field of `toType` that receives the value of `fromType.field`
 * when Zotero changes the item type. A value survives when the same field name exists in `toType`, or
 * when both fields share a base field (journalArticle.publicationTitle -> conferencePaper.proceedingsTitle);
 * otherwise the result is null (the value would be dropped by setType).
 * @param {any} json
 * @returns {SchemaInfo}
 */
export function createSchemaFromJSON(json) {
  const types = new Map();
  for (const [name, def] of Object.entries(json.itemTypes || {})) {
    const fields = new Map();
    for (const f of def.fields || []) fields.set(f.field, f.baseField || null);
    types.set(name, fields);
  }

  const baseOf = (fields, field) => fields.get(field) || field;

  return {
    isValidType(itemType) {
      return types.has(itemType);
    },
    isValidField(itemType, field) {
      const fields = types.get(itemType);
      return !!fields && fields.has(field);
    },
    mapField(fromType, field, toType) {
      const from = types.get(fromType);
      const to = types.get(toType);
      if (!from || !to || !from.has(field)) return null;
      if (to.has(field)) return field;            // same name: always kept
      const base = baseOf(from, field);
      for (const [name, baseField] of to) {
        if (name === base || baseField === base) return name;
      }
      return null;
    },
  };
}
