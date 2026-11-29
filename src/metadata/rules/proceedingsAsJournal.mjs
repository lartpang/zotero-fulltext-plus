// Rule proceedings-as-journal (offline): conference papers filed as journal articles
// ("Proceedings of ..." as publicationTitle, ICWSM/AAAI DOIs).
import { buildSuggestion, str } from './util.mjs';
import { aaaiVenueForDoi, isWhitelistedJournal, looksLikeConferenceProceedings } from '../venues.mjs';

export const proceedingsAsJournalRule = {
  id: 'proceedings-as-journal',
  summary: '会议论文被标成期刊文章',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (item.itemType !== 'journalArticle') return [];
    const pub = str(item.publicationTitle);
    const doi = ctx.ids.doi || '';
    const venue = aaaiVenueForDoi(doi);
    const proceedingsLike = /^proceedings of\b/i.test(pub) && !isWhitelistedJournal(pub);
    if (!proceedingsLike && !venue) return [];
    if (!venue && isWhitelistedJournal(pub)) return [];
    const strong = !!venue || looksLikeConferenceProceedings(pub);
    const set = {};
    if (venue) { set.conferenceName = venue.conferenceName; set.publisher = venue.publisher; }
    return [buildSuggestion(item, ctx, {
      ruleId: 'proceedings-as-journal', severity: 'warning', confidence: strong ? 0.9 : 0.75, toType: 'conferencePaper',
      summary: '会议论文被标成期刊文章',
      message: `publicationTitle“${pub}”${venue ? '且 DOI 前缀属于 AAAI 系列会议' : '是论文集名称'}，不在期刊白名单内，应改为 conferencePaper（proceedingsTitle 沿用原出处名）。`,
      set,
    })];
  },
};
