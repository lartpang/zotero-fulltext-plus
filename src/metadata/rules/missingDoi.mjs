// Rule missing-doi (online): title search finds a DOI for an item that has none.
import { getExtraValue } from '../extra.mjs';
import { TITLE_SEARCH_TYPES } from '../evidence.mjs';
import { buildSuggestion, hasOwnDoi, pickTitleHit, formatScore, yearOf } from './util.mjs';

export const missingDoiRule = {
  id: 'missing-doi',
  summary: '缺失 DOI',
  offline: false,
  needs: ['titleSearch', 'candidateDoiExists'],
  evaluate(item, ctx) {
    if (!TITLE_SEARCH_TYPES.includes(item.itemType) || hasOwnDoi(item, getExtraValue)) return [];
    const ev = ctx.evidence;
    const hit = pickTitleHit(item, ev.titleSearch, ctx, { minSim: 0.93, yearTol: 1 });
    if (!hit) return [];
    const doi = hit.record.doi;
    if (!ev.candidateDoiExists || ev.candidateDoiExists[doi] !== true) return [];
    const useExtra = !ctx.schema.isValidField(item.itemType, 'DOI');
    return [buildSuggestion(item, ctx, {
      ruleId: 'missing-doi', severity: 'info', confidence: 0.9,
      summary: `补全 DOI：${doi}`,
      message: `条目没有 DOI。按标题检索到 ${hit.record.source} 记录“${hit.record.title}”（标题相似度 ${formatScore(hit.score)}，年份 ${hit.record.year}，第一作者吻合），其 DOI 在 doi.org 可解析。`,
      set: useExtra ? {} : { DOI: doi },
      extraLines: useExtra ? [`DOI: ${doi}`] : [],
      evidence: [{ source: hit.record.source, url: `https://doi.org/${doi}`, note: `标题相似度 ${formatScore(hit.score)}；年份 ${hit.record.year}（条目 ${yearOf(item.date)}）；handle 存在` }],
    })];
  },
};
