// Rule arxiv-preprint (offline): arXiv papers stored as document/report/journalArticle should be preprints.
import { buildSuggestion, str } from './util.mjs';

const FROM_TYPES = new Set(['document', 'report', 'journalArticle']);

export const arxivPreprintRule = {
  id: 'arxiv-preprint',
  summary: 'arXiv 论文应为预印本',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    const id = ctx.ids.arxivId;
    if (!id) return [];
    const type = item.itemType;
    const abs = `https://arxiv.org/abs/${id}`;
    const arxivDoi = `10.48550/arXiv.${id}`;
    const hasDoi = !!ctx.ids.doi;

    if (type === 'preprint') {
      // already a preprint: only fill in missing arXiv fields
      const set = {};
      if (!str(item.repository)) set.repository = 'arXiv';
      if (!str(item.archiveID)) set.archiveID = `arXiv:${id}`;
      if (!hasDoi) set.DOI = arxivDoi;
      if (!str(item.url)) set.url = abs;
      if (!Object.keys(set).length) return [];
      const s = buildSuggestion(item, ctx, {
        ruleId: 'arxiv-preprint', severity: 'info', confidence: 0.9,
        summary: '补全 arXiv 预印本字段',
        message: `该预印本带有 arXiv 编号 ${id}，但 repository/archiveID/DOI/url 中有缺项，按 arXiv 规范补全。`,
        set,
      });
      return s.changes.length ? [s] : [];
    }

    if (!FROM_TYPES.has(type)) return [];
    if (type === 'journalArticle') {
      const pub = str(item.publicationTitle);
      if (pub && !/arxiv/i.test(pub)) return [];
    }
    if (hasDoi && !ctx.ids.doiIsArxiv) return [];        // formal DOI: a published paper, not a bare preprint
    if (str(item.proceedingsTitle) && !/arxiv/i.test(str(item.proceedingsTitle))) return [];

    const set = { repository: 'arXiv', archiveID: `arXiv:${id}` };
    if (!hasDoi) set.DOI = arxivDoi;
    if (!str(item.url)) set.url = abs;
    const noPreserve = /arxiv/i.test(str(item.publicationTitle)) ? ['publicationTitle'] : [];
    return [buildSuggestion(item, ctx, {
      ruleId: 'arxiv-preprint', severity: 'warning', confidence: 0.9, toType: 'preprint', noPreserve,
      summary: 'arXiv 论文应为预印本',
      message: `条目带有 arXiv 编号 ${id}，且没有正式出处，类型应为 preprint（repository=arXiv，archiveID=arXiv:${id}）。`,
      set,
    })];
  },
};
