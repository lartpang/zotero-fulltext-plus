// Rule working-notes (offline): CEUR-WS / CLEF / PAN / EVALITA / IberLEF working notes filed as document/preprint/journal.
import { buildSuggestion, str, yearOf } from './util.mjs';
import { CEUR_SERIES, clefWorkingNotes } from '../venues.mjs';

const FROM_TYPES = new Set(['document', 'preprint', 'journalArticle', 'report']);
const GENERIC = /ceur-ws\.org|\bCEUR\b|working notes/i;
const LABS = /(?<![A-Za-z])(CLEF|PAN|EVALITA|Evalita|IberEval|IberLEF)(?![A-Za-z])/;
const CLEF = /(?<![A-Za-z])CLEF(?![A-Za-z])/;

export const workingNotesRule = {
  id: 'working-notes',
  summary: '评测任务的 working notes 应为会议论文',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (!FROM_TYPES.has(item.itemType)) return [];
    const hay = [item.url, item.extra, item.publicationTitle, item.series, item.seriesTitle].map(str).join('\n');
    if (!GENERIC.test(hay) && !LABS.test(hay)) return [];
    const set = { series: CEUR_SERIES };
    if (CLEF.test(hay)) {
      const year = (/CLEF[-_ ]?(\d{4})/i.exec(hay) || [])[1] || yearOf(item.date);
      const pt = clefWorkingNotes(Number(year) || null);
      if (pt) set.proceedingsTitle = pt;
    }
    return [buildSuggestion(item, ctx, {
      ruleId: 'working-notes', severity: 'warning', confidence: 0.8, toType: 'conferencePaper',
      summary: '评测任务的 working notes 应为会议论文',
      message: `url/extra/出处中有 CEUR-WS、CLEF、PAN、EVALITA 或 IberLEF 等线索，这类 working notes 应为 conferencePaper，series 记为 ${CEUR_SERIES}。`,
      set,
    })];
  },
};
