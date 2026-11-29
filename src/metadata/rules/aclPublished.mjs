// Rule acl-published (offline, doiRecord optional): ACL Anthology papers stored as document/preprint.
import { buildSuggestion, str } from './util.mjs';
import { JOURNAL_VENUES } from '../venues.mjs';
import { titlesCompatible } from './util.mjs';

const ACL_URL = /(?:^|\/\/)(?:www\.)?(?:aclanthology\.org|aclweb\.org\/anthology)\/(?!$)/i;
const TACL = /^(?:Q\d\d-|\d{4}\.tacl-)/i;
const CL = /^(?:J\d\d-|\d{4}\.cl-)/i;

export const aclPublishedRule = {
  id: 'acl-published',
  summary: 'ACL Anthology 论文应为已发表论文',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    const type = item.itemType;
    const eligible = type === 'document' || (type === 'preprint' && !ctx.ids.arxivId);
    if (!eligible) return [];
    const doi = ctx.ids.doi || '';
    const url = str(item.url);
    const aclId = ctx.ids.aclId || '';
    const aclish = !!aclId || doi.startsWith('10.18653/') || ACL_URL.test(url);
    const tacl = TACL.test(aclId) || /^10\.1162\/tacl_a_/.test(doi);
    const cl = CL.test(aclId) || /^10\.1162\/coli_a_/.test(doi);
    if (!aclish && !tacl && !cl) return [];

    const rec = ctx.evidence && ctx.evidence.doiRecord;
    const usable = rec && rec.containerTitle && titlesCompatible(ctx.text, item.title, rec.title);

    if (tacl || cl) {
      const name = tacl ? JOURNAL_VENUES.tacl : JOURNAL_VENUES.cl;
      return [buildSuggestion(item, ctx, {
        ruleId: 'acl-published', severity: 'warning', confidence: 0.85, toType: 'journalArticle',
        summary: `${tacl ? 'TACL' : 'CL'} 论文应为期刊文章`,
        message: `url/DOI 表明这是 ACL Anthology 上的期刊论文（${name}），类型应为 journalArticle。`,
        set: { publicationTitle: name },
      })];
    }
    const set = {};
    if (usable) {
      set.proceedingsTitle = rec.containerTitle;
      if (rec.eventName) set.conferenceName = rec.eventName;
    }
    return [buildSuggestion(item, ctx, {
      ruleId: 'acl-published', severity: 'warning', confidence: 0.85, toType: 'conferencePaper',
      summary: 'ACL Anthology 论文应为会议论文',
      message: `url/DOI 表明这是 ACL Anthology 收录的已发表论文，类型应为 conferencePaper。${usable ? '论文集名称取自 DOI 记录。' : '没有 DOI 记录证据，论文集名称留空，请手动补填。'}`,
      set,
      evidence: usable ? [{ source: rec.source, url: doi ? `https://doi.org/${doi}` : undefined, note: `container-title：${rec.containerTitle}` }] : [],
    })];
  },
};
