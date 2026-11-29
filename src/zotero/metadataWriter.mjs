// Executes a W2 ApplyPlan against a real Zotero item (DESIGN §5.3, §2 red line 4).
//   item.setType app:chrome/content/zotero/xpcom/data/item.js:442 (drops fields the new type lacks, :477-517)
//   item.getFieldsNotInType :628   item.setField :662   item.saveTx({undoAction}) data/dataObject.js:990-1010
// Order: verify preconditions -> validate every field against the target type -> setType -> setField ->
// append extra lines -> saveTx. Nothing is mutated before all checks pass, so a refused plan leaves the
// cached item untouched. Fields that the type change would drop are always preserved in `extra`.

import { libraryWriteState, WRITE_STATE } from './libraryState.mjs';

export const UNDO_ACTION_ID = 'fulltext-plus-undo-metadata';
/** Fluent message shown when an item's library is read-only (library.editable is false). */
export const READ_ONLY_MESSAGE_ID = 'fulltext-plus-review-read-only-library';

function splitLines(extra) {
  return String(extra || '').split(/\r?\n/);
}

/** Append lines that are not yet present (exact match after trimming); keeps existing order. */
export function appendExtraLines(extra, lines) {
  let out = String(extra || '');
  const existing = new Set(splitLines(out).map((l) => l.trim()));
  for (const line of lines) {
    const t = String(line).trim();
    if (!t || existing.has(t)) continue;
    out += (out && !out.endsWith('\n') ? '\n' : '') + t;
    existing.add(t);
  }
  return out;
}

/**
 * @param {{ Zotero: any }} deps
 */
export function createMetadataWriter({ Zotero }) {
  function resolveItem(plan, libraryID) {
    const lib = libraryID ?? Zotero.Libraries.userLibraryID;
    return Zotero.Items.getByLibraryAndKey(lib, plan.itemKey) || null;
  }

  function currentValue(item, field) {
    if (field === 'itemType') return Zotero.ItemTypes.getName(item.itemTypeID);
    return item.getField(field) || '';
  }

  /**
   * @param {import('../core/types.mjs').ApplyPlan} plan
   * @param {{ libraryID?: number }} [ctx]
   * @returns {Promise<{ ok: boolean, skipped: string[], message?: string }>}
   */
  async function applyPlan(plan, ctx = {}) {
    const skipped = [];
    const item = resolveItem(plan, ctx.libraryID);
    if (!item) return { ok: false, skipped: ['item-not-found'], message: 'item not found: ' + plan.itemKey };
    if (!item.isRegularItem()) return { ok: false, skipped: ['not-regular-item'], message: 'not a regular item' };
    // A read-only group library cannot be changed: stop here with a clear reason instead of a raw save error.
    // ('files-read-only' libraries still allow editing fields.)
    if (libraryWriteState(item.libraryID, Zotero) === WRITE_STATE.READ_ONLY) {
      return { ok: false, skipped: [], readOnly: true, message: 'read-only library: citation metadata cannot be changed', messageId: READ_ONLY_MESSAGE_ID };
    }

    // 1. preconditions: every value the plan was computed from must still hold
    const stale = [];
    for (const p of plan.preconditions || []) {
      let cur;
      try { cur = currentValue(item, p.field); } catch (e) { cur = null; }
      if (cur === null || String(cur) !== String(p.expected)) {
        stale.push(p.field + ': expected "' + p.expected + '", found "' + cur + '"');
      }
    }
    if (stale.length) return { ok: false, skipped: stale, message: 'preconditions-failed' };

    // 2. validate the whole plan before touching the item
    let targetTypeID = item.itemTypeID;
    if (plan.setType) {
      targetTypeID = Zotero.ItemTypes.getID(plan.setType);
      if (!targetTypeID) return { ok: false, skipped: ['invalid-type:' + plan.setType], message: 'unknown item type' };
    }
    const fieldsToSet = [];
    for (const f of plan.setFields || []) {
      const fid = Zotero.ItemFields.getID(f.field);
      if (!fid || !Zotero.ItemFields.isValidForType(fid, targetTypeID)) {
        skipped.push(f.field + ': not valid for ' + (plan.setType || Zotero.ItemTypes.getName(item.itemTypeID)));
        continue;
      }
      fieldsToSet.push(f);
    }
    const extraLines = [...(plan.extraAppendLines || [])];
    if (plan.setType && targetTypeID !== item.itemTypeID) {
      // Safety net on top of the plan's own `preserved` lines: whatever setType() would still lose goes to extra
      const lost = item.getFieldsNotInType(targetTypeID, true) || [];
      for (const fid of lost) {
        const name = Zotero.ItemFields.getName(fid);
        const value = item.getField(name);
        if (!value) continue;
        const prefix = (name + ':').toLowerCase();
        if (extraLines.some((l) => String(l).trim().toLowerCase().startsWith(prefix))) continue;
        extraLines.push(name + ': ' + value);
      }
    }

    // 3. mutate and save as one undoable step
    try {
      if (plan.setType && targetTypeID !== item.itemTypeID) item.setType(targetTypeID);
      for (const f of fieldsToSet) item.setField(f.field, f.value);
      if (extraLines.length) {
        item.setField('extra', appendExtraLines(item.getField('extra'), extraLines));
      }
      await item.saveTx({ undoAction: UNDO_ACTION_ID });
    } catch (e) {
      return { ok: false, skipped, message: String(e && e.message || e) };
    }
    return { ok: true, skipped };
  }

  return { applyPlan, appendExtraLines };
}
