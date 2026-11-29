// Fulltext Plus — W2: helpers shared by the metadata rules, the evidence planner and the engine.
// Pure module. W1's text.mjs / ids.mjs are reached through the injected `ctx`/`deps`, never imported.

import { appendExtraLines } from '../extra.mjs';

/** @typedef {import('../../core/types.mjs').ItemSnapshot} ItemSnapshot */
/** @typedef {import('../../core/types.mjs').Suggestion} Suggestion */
/** @typedef {import('../../core/types.mjs').BibRecord} BibRecord */

export const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

/** Four-digit year found in a Zotero date string, or null. */
export function yearOf(date) {
  const m = /(?:^|\D)(1[5-9]\d\d|20\d\d)(?!\d)/.exec(str(date));
  return m ? Number(m[1]) : null;
}

export function lastWord(name) {
  const parts = str(name).split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

/** Family name of the first author (falls back to the first creator of any kind). */
export function firstAuthorLast(item) {
  const creators = Array.isArray(item.creators) ? item.creators : [];
  const c = creators.find((x) => x && x.creatorType === 'author') || creators[0];
  if (!c) return '';
  return str(c.lastName) || lastWord(c.name) || '';
}

/** Types that Zotero stores as regular bibliographic items. */
export function isRegularItem(item) {
  return !!item && item.itemType && !['attachment', 'note', 'annotation'].includes(item.itemType);
}

// ---------------------------------------------------------------------------
// type-aware field values
// ---------------------------------------------------------------------------

/**
 * Value that `field` will hold on `toType` right after Zotero's setType (direct field or via base field).
 * Same type: the current value. '' when the field is new on the target type.
 */
export function valueAfterType(item, toType, field, schema) {
  if (!toType || toType === item.itemType) return str(item[field]);
  if (schema.isValidField(item.itemType, field) && schema.mapField(item.itemType, field, toType) === field) {
    return str(item[field]);
  }
  for (const k of Object.keys(item)) {
    if (k === field || !schema.isValidField(item.itemType, k)) continue;
    if (schema.mapField(item.itemType, k, toType) === field && str(item[k])) return str(item[k]);
  }
  return '';
}

/** Source field on the item's current type that feeds `field` of `toType` (null if none holds a value). */
export function sourceFieldFor(item, toType, field, schema) {
  if (!toType || toType === item.itemType) return schema.isValidField(item.itemType, field) ? field : null;
  if (schema.isValidField(item.itemType, field) && schema.mapField(item.itemType, field, toType) === field) return field;
  for (const k of Object.keys(item)) {
    if (!schema.isValidField(item.itemType, k)) continue;
    if (schema.mapField(item.itemType, k, toType) === field) return k;
  }
  return null;
}

/** Non-empty fields that setType(toType) would drop. */
export function preservedFor(item, toType, schema, skip = []) {
  const out = [];
  for (const k of Object.keys(item)) {
    if (skip.includes(k) || !schema.isValidField(item.itemType, k)) continue;
    const v = str(item[k]);
    if (!v) continue;
    if (schema.mapField(item.itemType, k, toType) === null) out.push({ field: k, from: v, to: '' });
  }
  return out;
}

/**
 * Build a complete Suggestion for `item`.
 * @param {ItemSnapshot} item
 * @param {{schema: any}} ctx
 * @param {{ruleId: string, severity: string, confidence: number, summary: string, message: string,
 *   toType?: string, set?: Object<string,string>, extraLines?: string[], evidence?: Array<{source: string, url?: string, note: string}>,
 *   defaultChecked?: boolean, actionable?: boolean, noPreserve?: string[], forcePreserve?: string[]}} spec
 * @returns {Suggestion}
 */
export function buildSuggestion(item, ctx, spec) {
  const schema = ctx.schema;
  const target = spec.toType && spec.toType !== item.itemType ? spec.toType : item.itemType;
  const typeChange = target !== item.itemType ? { from: item.itemType, to: target } : null;
  const changes = [];
  for (const [field, value] of Object.entries(spec.set || {})) {
    if (!schema.isValidField(target, field)) continue;
    const to = str(value);
    const from = valueAfterType(item, target, field, schema);
    if (from === to) continue;
    changes.push({ field, from, to });
  }
  const lines = (spec.extraLines || []).filter(Boolean);
  if (lines.length) {
    const before = typeof item.extra === 'string' ? item.extra : '';
    const after = appendExtraLines(before, lines);
    if (after !== before) changes.push({ field: 'extra', from: before, to: after });
  }
  const preserved = typeChange ? preservedFor(item, target, schema, ['extra', ...(spec.noPreserve || [])]) : [];
  if (typeChange) {
    // fields that survive setType under another name but whose value must still be recorded (e.g. preprint.repository)
    for (const f of spec.forcePreserve || []) {
      const v = str(item[f]);
      if (v && !preserved.some((p) => p.field === f)) preserved.push({ field: f, from: v, to: '' });
    }
  }
  const actionable = spec.actionable !== false;
  return {
    id: `${spec.ruleId}:${item.key}`,
    ruleId: spec.ruleId,
    itemKey: item.key,
    severity: spec.severity,
    confidence: spec.confidence,
    summary: spec.summary,
    message: spec.message,
    typeChange,
    changes,
    preserved,
    evidence: spec.evidence || [],
    defaultChecked: spec.defaultChecked !== undefined ? spec.defaultChecked : actionable && spec.confidence >= 0.8,
    actionable,
  };
}

// ---------------------------------------------------------------------------
// evidence matching helpers
// ---------------------------------------------------------------------------

const MAIN_TITLE_SPLIT = /\s*[:：]\s+|\s+[–—]\s+|\s+-\s+/;

/** Title match score in 0..1 between an item title and a record title (subtitle-tolerant, never above full similarity+0). */
export function titleHitScore(text, itemTitle, recTitle) {
  const a = str(itemTitle);
  const b = str(recTitle);
  if (!a || !b) return 0;
  let best = text.titleSimilarity(a, b);
  const main = a.split(MAIN_TITLE_SPLIT)[0];
  if (main && main !== a && !MAIN_TITLE_SPLIT.test(b)) best = Math.max(best, text.titleSimilarity(main, b) * 0.97);
  const mainB = b.split(MAIN_TITLE_SPLIT)[0];
  if (mainB && mainB !== b && !MAIN_TITLE_SPLIT.test(a)) best = Math.max(best, text.titleSimilarity(a, mainB) * 0.97);
  return best;
}

/** Looser "same work" test used by doi-mismatch: similar, or one title is contained in the other. */
export function titlesCompatible(text, a, b) {
  if (!str(a) || !str(b)) return true;
  if (titleHitScore(text, a, b) >= 0.75) return true;
  const na = ` ${text.normalizeTitle(a)} `;
  const nb = ` ${text.normalizeTitle(b)} `;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return short.trim().split(' ').length >= 3 && long.includes(short);
}

const ARTICLE_RECORD_TYPES = new Set(['article-journal', 'review', 'review-book', 'paper-conference', 'article', 'proceedings-article']);

/** True when a DOI record of type `recType` cannot be the item's own record (DESIGN §5.2.4 doi-mismatch). */
export function typeConflict(itemType, recType) {
  const r = str(recType);
  if (!r) return false;
  if (itemType === 'book' || itemType === 'bookSection') return ARTICLE_RECORD_TYPES.has(r);
  if (itemType === 'dataset') return ARTICLE_RECORD_TYPES.has(r) || r === 'book' || r === 'chapter';
  return false;
}

export function authorMatches(text, item, rec) {
  const a = text.normalizeTitle(lastWord(firstAuthorLast(item)));
  const b = text.normalizeTitle(lastWord(rec.authorsLast && rec.authorsLast[0]));
  return !!a && a === b;
}

const SKIP_RECORD_TYPES = new Set(['peer-review', 'component', 'reference-entry', 'report-component', 'journal-issue', 'proceedings']);

/**
 * Best title-search hit that is plausibly the same work as `item`.
 * @param {ItemSnapshot} item
 * @param {BibRecord[]|undefined} records
 * @param {{text: any}} ctx
 * @param {{minSim?: number, yearTol?: number, requireYear?: boolean, requireAuthor?: boolean,
 *   exclude?: Iterable<string>, allowArxivDoi?: boolean, requireDoi?: boolean, accept?: (rec: BibRecord) => boolean}} [opts]
 * @returns {{record: BibRecord, score: number}|null}
 */
export function pickTitleHit(item, records, ctx, opts = {}) {
  const { minSim = 0.93, yearTol = 1, requireYear = true, requireAuthor = true, requireDoi = true } = opts;
  const exclude = new Set([...(opts.exclude || [])].map((d) => String(d).toLowerCase()));
  const allowArxiv = opts.allowArxivDoi !== undefined ? opts.allowArxivDoi : item.itemType === 'preprint';
  const itemYear = yearOf(item.date);
  const ranked = [];
  for (const rec of records || []) {
    if (!rec || !rec.title) continue;
    if (requireDoi && !rec.doi) continue;
    if (rec.doi && exclude.has(rec.doi)) continue;
    if (SKIP_RECORD_TYPES.has(rec.type)) continue;
    if (rec.doi && !allowArxiv && rec.doi.startsWith('10.48550/')) continue;
    if (opts.accept && !opts.accept(rec)) continue;
    const score = titleHitScore(ctx.text, item.title, rec.title);
    if (score < minSim) continue;
    if (requireYear) {
      if (itemYear == null || rec.year == null || Math.abs(itemYear - rec.year) > yearTol) continue;
    }
    if (requireAuthor && !authorMatches(ctx.text, item, rec)) continue;
    ranked.push({ record: rec, score });
  }
  ranked.sort((x, y) => y.score - x.score);   // Array.prototype.sort is stable
  return ranked[0] || null;
}

export function formatScore(n) {
  return (Math.round(n * 100) / 100).toFixed(2);
}

// ---------------------------------------------------------------------------
// shared rule logic (used by both the rules and evidence.planFollowUp)
// ---------------------------------------------------------------------------

/** Does the item have a DOI in its DOI field or an extra "DOI:" line? (url-derived DOIs do not count.) */
export function hasOwnDoi(item, getExtraValue) {
  return !!str(item.DOI) || !!getExtraValue(str(item.extra), 'DOI');
}

/**
 * doi-mismatch analysis of the item's current DOI against its DOI record.
 * @returns {{kind: 'unresolved'|'mismatch', reasons: string[], titleSim: number|null}|null}
 */
export function detectDoiProblem(item, ev, ctx) {
  if (!ev || ev.doiRecord === undefined) return null;
  const rec = ev.doiRecord;
  if (rec === null) {
    if (ev.doiExists === true) return null;
    return { kind: 'unresolved', reasons: ['doi.org 查不到该 DOI（404）'], titleSim: null };
  }
  const reasons = [];
  let titleSim = null;
  if (rec.title && item.title) {
    titleSim = titleHitScore(ctx.text, item.title, rec.title);
    if (!titlesCompatible(ctx.text, item.title, rec.title)) {
      reasons.push(`DOI 记录标题“${rec.title}”与条目标题相似度仅 ${formatScore(titleSim)}`);
    }
  }
  if (typeConflict(item.itemType, rec.type)) {
    reasons.push(`DOI 记录类型为 ${rec.type}，与条目类型 ${item.itemType} 不符`);
  }
  return reasons.length ? { kind: 'mismatch', reasons, titleSim } : null;
}

/** Replacement DOI for a wrong/missing DOI from the title search (qualified top hit; handle check not applied here). */
export function findReplacementHit(item, ev, ctx, currentDoi) {
  return pickTitleHit(item, ev && ev.titleSearch, ctx, { exclude: currentDoi ? [currentDoi] : [] });
}

const PUBLISHED_TYPES = new Set(['paper-conference', 'article-journal', 'proceedings-article']);

/**
 * published-version: where does the formal version of a preprint come from?
 * @returns {{doi: string, via: 'doi-field'|'arxiv-doi'|'title-search', record: BibRecord|null, journalRef?: string, verified: boolean}|null}
 */
export function findPublishedCandidate(item, ev, ctx) {
  if (item.itemType !== 'preprint') return null;
  const ids = ctx.ids;
  if (ids.doi && !ids.doiIsArxiv && !ids.doi.startsWith('10.48550/')) {
    return { doi: ids.doi, via: 'doi-field', record: (ev && ev.doiRecord) || null, verified: true };
  }
  const ar = ev && ev.arxivRecord;
  if (ar && ar.doi && !ar.doi.startsWith('10.48550/')) {
    // Authors fill arXiv's DOI field themselves, often with the publisher's DOI before it is registered
    // (e.g. ACM proceedings of an upcoming conference). Only trust it once doi.org knows the handle.
    const exists = ev && ev.candidateDoiExists ? ev.candidateDoiExists[ar.doi] : undefined;
    // the formal version's own record, when the follow-up round fetched it (see planFollowUp)
    const record = (ev && ev.publishedRecords && ev.publishedRecords[ar.doi]) || null;
    return { doi: ar.doi, via: 'arxiv-doi', record, journalRef: ar.journalRef, verified: exists === true, exists };
  }
  const hit = pickTitleHit(item, ev && ev.titleSearch, ctx, {
    minSim: 0.95, yearTol: 2, accept: (r) => PUBLISHED_TYPES.has(r.type),
  });
  if (hit) {
    const checked = ev && ev.candidateDoiExists ? ev.candidateDoiExists[hit.record.doi] : undefined;
    return { doi: hit.record.doi, via: 'title-search', record: hit.record, verified: checked === true };
  }
  return null;
}
