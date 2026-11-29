// Rule lrec-as-journal (offline): LREC papers filed under the journal "Language Resources and Evaluation".
import { buildSuggestion, str, yearOf } from './util.mjs';
import { LREC_PUBLISHER, lrecConferenceName, lrecProceedings } from '../venues.mjs';

export const lrecAsJournalRule = {
  id: 'lrec-as-journal',
  summary: 'LREC 论文被挂到同名期刊',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (item.itemType !== 'journalArticle') return [];
    const pub = ctx.text.normalizeTitle(str(item.publicationTitle));
    if (pub !== 'language resources and evaluation') return [];
    const doi = ctx.ids.doi || '';
    if (doi.startsWith('10.1007/s10579')) return [];
    const url = str(item.url);
    const urlYear = /aclanthology\.org\/(\d{4})\.lrec/i.exec(url);
    const lrecUrl = /lrec-conf\.org/i.test(url) || !!urlYear;
    const noDoiNoVolume = !doi && !str(item.volume);
    if (!lrecUrl && !noDoiNoVolume) return [];
    const year = urlYear ? Number(urlYear[1]) : yearOf(item.date);
    const set = { conferenceName: lrecConferenceName(year), publisher: LREC_PUBLISHER };
    const proceedings = lrecProceedings(year);
    if (proceedings) set.proceedingsTitle = proceedings;
    return [buildSuggestion(item, ctx, {
      ruleId: 'lrec-as-journal', severity: 'warning', confidence: 0.85, toType: 'conferencePaper',
      summary: `LREC${year ? ` ${year}` : ''} 论文被挂到期刊 Language Resources and Evaluation`,
      message: `publicationTitle 为期刊名 Language Resources and Evaluation，但 DOI 不是该刊的 10.1007/s10579，且${lrecUrl ? 'url 指向 LREC 论文集' : '没有 DOI 和卷号'}。应为 LREC 会议论文。`,
      set,
    })];
  },
};
