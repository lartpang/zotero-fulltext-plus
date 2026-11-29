// Fulltext Plus — W2: turn the user's selected Suggestions for one item into an ApplyPlan (executed by W3), and
// into diff rows for the review dialog. Nothing here touches the library.

import { appendExtraLines, addedExtraLines } from './extra.mjs';
import { sourceFieldFor, str } from './rules/util.mjs';

/** @typedef {import('../core/types.mjs').ItemSnapshot} ItemSnapshot */
/** @typedef {import('../core/types.mjs').Suggestion} Suggestion */
/** @typedef {import('../core/types.mjs').ApplyPlan} ApplyPlan */

/**
 * Merge selected suggestions for one item.
 *  - one target type wins (highest confidence); changes of rejected suggestions are dropped and listed in `conflicts`;
 *  - two different values for one field: the higher-confidence suggestion wins, the other is listed in `conflicts`;
 *  - values that get overwritten (DOI) and fields that setType would drop are written to `extraAppendLines`;
 *  - `preconditions` list the item type and the current value of every field about to change (read on the original type).
 * Extra properties beyond the ApplyPlan typedef: `setFields[].from` (value shown in the diff), and
 *  - `conflicts`: `kept` / `dropped` are suggestion ids (`kept` is '' when the field is not valid on the final type);
 *    a type conflict has field 'itemType' and drops the whole suggestion;
 *  - `droppedSuggestionIds`: suggestions of which nothing is written (type conflict, or every change lost);
 *  - `partialSuggestionIds`: suggestions of which only some changes are written;
 *  - `appliedSuggestionIds`: every selected suggestion that contributes at least one change (partial ones included).
 * `suggestionIds` keeps listing every suggestion that was not rejected by a type conflict.
 * @param {ItemSnapshot} item
 * @param {Suggestion[]} selected
 * @param {import('../core/types.mjs').SchemaInfo} schema
 * @returns {ApplyPlan & {
 *   conflicts: Array<{field: string, kept: string, dropped: string, keptValue: string, droppedValue: string}>,
 *   appliedSuggestionIds: string[], droppedSuggestionIds: string[], partialSuggestionIds: string[]}}
 */
export function computeApplyPlan(item, selected, schema) {
  const sorted = (selected || []).map((s, i) => ({ s, i })).sort((a, b) => (b.s.confidence - a.s.confidence) || (a.i - b.i)).map((x) => x.s);
  const conflicts = [];

  // pass 1: final item type
  let finalType = item.itemType;
  let typeOwner = null;
  const rejected = new Set();
  for (const s of sorted) {
    if (!s.typeChange) continue;
    if (!typeOwner) { typeOwner = s; finalType = s.typeChange.to; continue; }
    if (s.typeChange.to !== finalType) {
      rejected.add(s);
      conflicts.push({ field: 'itemType', kept: typeOwner.id, dropped: s.id, keptValue: finalType, droppedValue: s.typeChange.to });
    }
  }
  const typeChanged = finalType !== item.itemType;

  // pass 2: merge field changes
  /** @type {Map<string, {value: string, from: string, owner: string}>} */
  const fields = new Map();
  const extraLines = [];
  const ids = [];
  /** @type {Map<string, {kept: number, lost: number}>} per suggestion: changes that reach the item / are dropped */
  const tally = new Map();
  for (const s of sorted) {
    if (rejected.has(s)) continue;
    ids.push(s.id);
    // the winning type change itself counts as a written change
    const t = { kept: s.typeChange && s.typeChange.to === finalType ? 1 : 0, lost: 0 };
    tally.set(s.id, t);
    for (const c of s.changes || []) {
      if (c.field === 'extra') { extraLines.push(...addedExtraLines(c.from, c.to)); t.kept++; continue; }
      if (!schema.isValidField(finalType, c.field)) {
        conflicts.push({ field: c.field, kept: '', dropped: s.id, keptValue: '', droppedValue: c.to });
        t.lost++;
        continue;
      }
      const prev = fields.get(c.field);
      if (!prev) { fields.set(c.field, { value: c.to, from: c.from, owner: s.id }); t.kept++; continue; }
      if (prev.value !== c.to) {
        conflicts.push({ field: c.field, kept: prev.owner, dropped: s.id, keptValue: prev.value, droppedValue: c.to });
        t.lost++;
      } else {
        t.kept++; // same value as the winner: the suggestion's intent is in the item
      }
    }
    // fields overwritten with another value: remember the old DOI
    for (const c of s.changes || []) {
      if (c.field === 'DOI' && str(c.from) && c.to !== c.from) {
        const winner = fields.get('DOI');
        if (winner && winner.owner === s.id) extraLines.push(`Original DOI: ${str(c.from)}`);
      }
    }
  }

  // preserved fields of the winning type change(s) go to extra
  const preservedSources = [];
  for (const s of sorted) {
    if (rejected.has(s) || !s.typeChange || s.typeChange.to !== finalType) continue;
    for (const p of s.preserved || []) {
      extraLines.push(`${p.field}: ${str(p.from)}`);
      preservedSources.push(p.field);
    }
  }

  const present = new Set(str(item.extra).split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const extraAppendLines = [];
  for (const l of extraLines) {
    const line = l.trim();
    if (!line || present.has(line)) continue;
    present.add(line);
    extraAppendLines.push(line);
  }

  const setFields = [];
  const preconditions = [{ field: 'itemType', expected: item.itemType }];
  const seen = new Set(['itemType']);
  const addPrecondition = (field) => {
    if (!field || seen.has(field) || !schema.isValidField(item.itemType, field)) return;
    seen.add(field);
    preconditions.push({ field, expected: str(item[field]) });
  };
  for (const [field, v] of fields) {
    const src = sourceFieldFor(item, finalType, field, schema);
    const from = src ? str(item[src]) : '';
    setFields.push({ field, value: v.value, from });
    if (src) addPrecondition(src);
  }
  for (const f of preservedSources) addPrecondition(f);

  // Per-suggestion outcome, in the order the suggestions were handed in
  const droppedSuggestionIds = [];
  const partialSuggestionIds = [];
  const appliedSuggestionIds = [];
  const reported = new Set();
  for (const s of selected || []) {
    if (reported.has(s.id)) continue;
    reported.add(s.id);
    if (rejected.has(s)) { droppedSuggestionIds.push(s.id); continue; }
    const t = tally.get(s.id);
    if (t.lost > 0 && t.kept === 0) droppedSuggestionIds.push(s.id);
    else {
      appliedSuggestionIds.push(s.id);
      if (t.lost > 0) partialSuggestionIds.push(s.id);
    }
  }

  return {
    itemKey: item.key,
    setType: typeChanged ? finalType : null,
    setFields,
    extraAppendLines,
    preconditions,
    suggestionIds: ids,
    conflicts,
    appliedSuggestionIds,
    droppedSuggestionIds,
    partialSuggestionIds,
  };
}

/**
 * What the review window should show after a write: which of the selected suggestions reached the item.
 * When the write failed (or no plan could be computed) nothing was applied and nothing counts as conflict-dropped.
 * @param {ReturnType<typeof computeApplyPlan>|null} plan
 * @param {boolean} written  the writer reported ok
 * @returns {{appliedIds: string[], droppedIds: string[], partialIds: string[],
 *            conflicts: Array<{field: string, kept: string, dropped: string, keptValue: string, droppedValue: string}>}}
 */
export function applyOutcome(plan, written) {
  if (!plan || !written) return { appliedIds: [], droppedIds: [], partialIds: [], conflicts: [] };
  return {
    appliedIds: plan.appliedSuggestionIds.slice(),
    droppedIds: plan.droppedSuggestionIds.slice(),
    partialIds: plan.partialSuggestionIds.slice(),
    conflicts: plan.conflicts.map((c) => ({ ...c })),
  };
}

/**
 * Rows for the review dialog: type change, each field write (before -> after), and the new `extra` content.
 * @param {ItemSnapshot} item
 * @param {ApplyPlan} plan
 * @returns {Array<{field: string, before: string, after: string, kind: 'type'|'set'|'extra'}>}
 */
export function planToDiffRows(item, plan) {
  const rows = [];
  if (plan.setType) rows.push({ field: 'itemType', before: item.itemType, after: plan.setType, kind: 'type' });
  for (const f of plan.setFields) {
    const before = f.from !== undefined ? f.from : str(item[f.field]);
    rows.push({ field: f.field, before, after: f.value, kind: 'set' });
  }
  if (plan.extraAppendLines.length) {
    const before = typeof item.extra === 'string' ? item.extra : '';
    rows.push({ field: 'extra', before, after: appendExtraLines(before, plan.extraAppendLines), kind: 'extra' });
  }
  return rows;
}
