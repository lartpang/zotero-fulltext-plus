// Fulltext Plus — W2: the metadata rule engine. Evaluates rules against an item (+ evidence) and returns Suggestions.
// It never writes anything; apply.mjs turns the user's selection into an ApplyPlan for W3.

import { ALL_RULES } from './rules/index.mjs';
import { isRegularItem } from './rules/util.mjs';

/** @typedef {import('../core/types.mjs').ItemSnapshot} ItemSnapshot */
/** @typedef {import('../core/types.mjs').Suggestion} Suggestion */
/** @typedef {import('../core/types.mjs').Evidence} Evidence */

const EVIDENCE_PRESENT = (ev, key) => ev[key] !== undefined;

/**
 * @param {{schema: import('../core/types.mjs').SchemaInfo, deps: {text: any, ids: any}, rules?: any[], disabledRules?: string[]}} opts
 */
export function createMetadataEngine(opts) {
  const { schema, deps } = opts;
  const rules = opts.rules || ALL_RULES;
  const disabled = new Set(opts.disabledRules || []);
  const active = rules.filter((r) => !disabled.has(r.id));
  /** rule exceptions are isolated per rule/item and collected here (a broken rule must not abort a batch) */
  const errors = [];

  /** drop changes that are not valid on the target type; drop suggestions that no longer do anything */
  function sanitize(item, s) {
    const target = s.typeChange ? s.typeChange.to : item.itemType;
    const changes = s.changes.filter((c) => c.field === 'extra' || schema.isValidField(target, c.field));
    if (s.typeChange && !schema.isValidType(s.typeChange.to)) return null;
    if (s.actionable && !s.typeChange && !changes.length) return null;
    return { ...s, changes };
  }

  function evaluateItem(item, evidence) {
    if (!isRegularItem(item)) return [];
    const ev = evidence || {};
    const ctx = { evidence: ev, schema, ids: deps.ids.extractIdentifiers(item), text: deps.text, idsLib: deps.ids };
    /** @type {Suggestion[]} */
    const out = [];
    for (const rule of active) {
      if (!rule.offline && !(rule.needs || []).every((n) => EVIDENCE_PRESENT(ev, n))) continue;
      let produced;
      try {
        produced = rule.evaluate(item, ctx) || [];
      } catch (e) {
        errors.push({ itemKey: item.key, ruleId: rule.id, message: e && e.message ? e.message : String(e) });
        continue;
      }
      for (const s of produced) {
        const clean = sanitize(item, s);
        if (clean) out.push(clean);
      }
    }
    return resolveTypeConflicts(out);
  }

  /** only the most confident type change keeps defaultChecked; the others are unchecked and say why */
  function resolveTypeConflicts(list) {
    const typed = list.filter((s) => s.typeChange && s.actionable);
    if (typed.length < 2) return list;
    const ranked = [...typed].sort((a, b) => b.confidence - a.confidence);
    const winner = ranked[0];
    const losers = new Set(ranked.filter((s) => s !== winner && s.typeChange.to !== winner.typeChange.to));
    if (!losers.size) return list;
    return list.map((s) => (losers.has(s)
      ? { ...s, defaultChecked: false, message: `${s.message}（与“${winner.summary}”的类型变更冲突，默认不勾选。）` }
      : s));
  }

  return {
    errors,
    evaluateItem,
    /**
     * @param {ItemSnapshot[]} items
     * @param {Map<string, Evidence>} [evidenceByKey]
     * @returns {Suggestion[]}
     */
    evaluateAll(items, evidenceByKey) {
      const out = [];
      for (const item of items) out.push(...evaluateItem(item, evidenceByKey && evidenceByKey.get(item.key)));
      return out;
    },
  };
}
