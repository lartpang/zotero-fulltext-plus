// Rule doi-mismatch (online): the item's DOI belongs to a different work (title or type family conflict),
// or does not resolve at all.
import { buildSuggestion, detectDoiProblem, findReplacementHit, formatScore, str } from './util.mjs';

export const doiMismatchRule = {
  id: 'doi-mismatch',
  summary: 'DOI 与条目不符',
  offline: false,
  needs: ['doiRecord'],
  evaluate(item, ctx) {
    const ev = ctx.evidence;
    const doi = ctx.ids.doi;
    if (!doi) return [];
    const problem = detectDoiProblem(item, ev, ctx);
    if (!problem) return [];
    const hit = findReplacementHit(item, ev, ctx, doi);
    const verified = !!(hit && ev.candidateDoiExists && ev.candidateDoiExists[hit.record.doi] === true);
    const why = problem.reasons.join('；');
    const rec = ev.doiRecord;
    const evidence = rec ? [{ source: rec.source, url: `https://doi.org/${doi}`, note: `DOI 记录：${rec.type}，“${rec.title}”` }] : [{ source: 'doi.org', url: `https://doi.org/${doi}`, note: 'DOI 无法解析' }];
    if (hit && verified) {
      const newDoi = hit.record.doi;
      evidence.push({ source: hit.record.source, url: `https://doi.org/${newDoi}`, note: `标题检索首选：“${hit.record.title}”，相似度 ${formatScore(hit.score)}，handle 存在` });
      return [buildSuggestion(item, ctx, {
        ruleId: 'doi-mismatch', severity: 'error', confidence: 0.85,
        summary: `DOI 指向别的作品，建议换成 ${newDoi}`,
        message: `${why}。按标题检索到更吻合的记录（DOI ${newDoi}），旧 DOI 将记入 extra（Original DOI）。`,
        set: { DOI: newDoi },
        extraLines: [`Original DOI: ${str(item.DOI) || doi}`],
        evidence,
      })];
    }
    return [buildSuggestion(item, ctx, {
      ruleId: 'doi-mismatch', severity: 'error', confidence: 0.7, actionable: false, defaultChecked: false,
      summary: problem.kind === 'unresolved' ? 'DOI 无法解析' : 'DOI 指向别的作品',
      message: `${why}。没有找到合格的替代 DOI，请人工核对。`,
      evidence,
    })];
  },
};
