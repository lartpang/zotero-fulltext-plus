// Rule doi-format (offline): the DOI field holds something that is not a DOI (e.g. a landing-page URL).
import { buildSuggestion, str } from './util.mjs';

export const doiFormatRule = {
  id: 'doi-format',
  summary: 'DOI 字段内容不是 DOI',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    const raw = str(item.DOI);
    if (!raw || ctx.idsLib.cleanDOI(raw)) return [];
    const url = str(item.url);
    const movable = !url && /^https?:\/\//i.test(raw);
    if (movable) {
      return [buildSuggestion(item, ctx, {
        ruleId: 'doi-format', severity: 'warning', confidence: 0.6, defaultChecked: false,
        summary: 'DOI 字段是网址，应移到 url',
        message: `DOI 字段的内容“${raw}”不是有效的 DOI，而是一个网址。建议把它移到 url 字段，并把原值记在 extra（Original DOI）。`,
        set: { DOI: '', url: raw },
        extraLines: [`Original DOI: ${raw}`],
      })];
    }
    return [buildSuggestion(item, ctx, {
      ruleId: 'doi-format', severity: 'warning', confidence: 0.6, defaultChecked: false, actionable: false,
      summary: 'DOI 字段内容不是 DOI',
      message: `DOI 字段的内容“${raw}”不是有效的 DOI${url ? '，而 url 字段已有内容，无法自动移动' : ''}。请人工核对。`,
    })];
  },
};
