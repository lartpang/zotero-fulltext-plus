// Rule dataset (offline + doiRecord): dataset records filed as document/report/webpage.
import { buildSuggestion, str } from './util.mjs';
import { DATASET_REPOSITORIES } from '../venues.mjs';

const FROM_TYPES = new Set(['document', 'report', 'webpage', 'blogPost', 'manuscript', 'computerProgram']);

function parseUrl(u) {
  try { return new URL(u); } catch { return null; }
}

export const datasetRule = {
  id: 'dataset',
  summary: '数据集应为 dataset 类型',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (!FROM_TYPES.has(item.itemType)) return [];
    const prefix = ctx.ids.doiPrefix || '';
    const rec = ctx.evidence && ctx.evidence.doiRecord;
    let repository = '';
    let why = '';
    if (prefix === '10.17632' || prefix === '10.24432') {
      repository = DATASET_REPOSITORIES[prefix];
      why = `DOI 前缀 ${prefix} 只颁给数据集（${repository}）`;
    } else if (prefix === '10.5281' && rec && rec.type === 'dataset') {
      repository = DATASET_REPOSITORIES[prefix];
      why = 'DOI 记录类型为 dataset（Zenodo）';
    } else {
      const u = parseUrl(str(item.url));
      if (u && /(^|\.)huggingface\.co$/i.test(u.hostname) && /^\/datasets\//i.test(u.pathname)) {
        repository = 'Hugging Face';
        why = 'url 指向 Hugging Face 数据集页面';
      }
    }
    if (!repository) return [];
    return [buildSuggestion(item, ctx, {
      ruleId: 'dataset', severity: 'warning', confidence: 0.9, toType: 'dataset',
      summary: `数据集应为 dataset 类型（${repository}）`,
      message: `${why}，类型应为 dataset，repository 记为 ${repository}。`,
      set: { repository },
      evidence: rec && rec.type === 'dataset' ? [{ source: rec.source, note: 'DOI 记录类型 dataset' }] : [],
    })];
  },
};
