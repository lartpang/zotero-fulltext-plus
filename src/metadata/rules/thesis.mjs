// Rule thesis (offline + doiRecord): theses filed as document/report/book.
import { buildSuggestion, str } from './util.mjs';
import { THESIS_DOI_PREFIXES } from '../venues.mjs';

const FROM_TYPES = new Set(['document', 'report', 'book']);
const THESIS_WORDS = /\b(thesis|dissertation|diplomarbeit|masterarbeit|bachelorarbeit)\b|学位论文/i;

function guessThesisType(hay) {
  if (/\b(phd|doctoral|doctorate|dissertation)\b/i.test(hay)) return 'PhD thesis';
  if (/\b(master|masterarbeit|diplomarbeit)\b/i.test(hay)) return "Master's thesis";
  if (/\b(bachelor|bachelorarbeit)\b/i.test(hay)) return "Bachelor's thesis";
  return '';
}

export const thesisRule = {
  id: 'thesis',
  summary: '学位论文应为 thesis 类型',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (!FROM_TYPES.has(item.itemType)) return [];
    const rec = ctx.evidence && ctx.evidence.doiRecord;
    const hay = [item.title, item.extra, item.genre, item.reportType, item.type, item.url].map(str).join('\n');
    const prefix = ctx.ids.doiPrefix || '';
    const university = THESIS_DOI_PREFIXES[prefix] || '';
    let why = '';
    if (rec && rec.type === 'thesis') why = 'DOI 记录类型为 thesis';
    else if (THESIS_WORDS.test(hay)) why = '标题/extra/url 中有 thesis、dissertation 等字样';
    else if (university) why = `DOI 前缀 ${prefix} 属于 ${university} 的学位论文仓库`;
    if (!why) return [];
    const set = {};
    const hasPublisher = !!(str(item.publisher) || str(item.institution));
    const uni = (rec && rec.type === 'thesis' && (rec.repository || rec.publisher)) || university;
    if (!hasPublisher && uni) set.university = uni;
    const tt = guessThesisType(hay);
    if (tt) set.thesisType = tt;
    return [buildSuggestion(item, ctx, {
      ruleId: 'thesis', severity: 'warning', confidence: 0.8, toType: 'thesis',
      summary: '学位论文应为 thesis 类型',
      message: `${why}，类型应为 thesis。`,
      set,
    })];
  },
};
