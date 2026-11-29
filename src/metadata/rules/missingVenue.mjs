// Rule missing-venue (offline report + doiRecord/titleSearch): conference papers without any venue, journal articles without journal.
import { buildSuggestion, pickTitleHit, str, titlesCompatible } from './util.mjs';

export const missingVenueRule = {
  id: 'missing-venue',
  summary: '缺少出处',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    const type = item.itemType;
    const confMissing = type === 'conferencePaper' && !str(item.proceedingsTitle) && !str(item.conferenceName);
    const jourMissing = type === 'journalArticle' && !str(item.publicationTitle);
    if (!confMissing && !jourMissing) return [];
    const ev = ctx.evidence || {};
    let rec = ev.doiRecord && ev.doiRecord.containerTitle && titlesCompatible(ctx.text, item.title, ev.doiRecord.title) ? ev.doiRecord : null;
    let source = 'doi';
    if (!rec) {
      const hit = pickTitleHit(item, ev.titleSearch, ctx, { requireDoi: false, minSim: 0.93, accept: (r) => !!r.containerTitle });
      if (hit) { rec = hit.record; source = 'title-search'; }
    }
    if (rec) {
      const set = confMissing
        ? { proceedingsTitle: rec.containerTitle, ...(rec.eventName ? { conferenceName: rec.eventName } : {}) }
        : { publicationTitle: rec.containerTitle };
      return [buildSuggestion(item, ctx, {
        ruleId: 'missing-venue', severity: 'info', confidence: 0.8,
        summary: confMissing ? '补全论文集名称' : '补全期刊名称',
        message: `条目缺少${confMissing ? '论文集名称和会议名' : '期刊名'}。${source === 'doi' ? 'DOI 记录' : '标题检索结果'}给出出处：${rec.containerTitle}。`,
        set,
        evidence: [{ source: rec.source, url: rec.doi ? `https://doi.org/${rec.doi}` : undefined, note: `container-title：${rec.containerTitle}` }],
      })];
    }
    return [buildSuggestion(item, ctx, {
      ruleId: 'missing-venue', severity: 'warning', confidence: 0.5, actionable: false, defaultChecked: false,
      summary: confMissing ? '会议论文缺少论文集名称和会议名' : '期刊文章缺少期刊名',
      message: `${confMissing ? '会议论文没有填写 proceedingsTitle 和 conferenceName' : '期刊文章没有填写 publicationTitle'}，目前没有证据可以自动补全，请人工补填。`,
    })];
  },
};
