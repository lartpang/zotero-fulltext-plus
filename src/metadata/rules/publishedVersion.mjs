// Rule published-version (offline for formal DOIs; online with arXiv record / title search):
// an arXiv preprint whose formal version exists.
import { buildSuggestion, findPublishedCandidate, yearOf } from './util.mjs';
import { aaaiVenueForDoi, icwsmWorkshopVenueForDoi, workshopNameFromJournalRef } from '../venues.mjs';

const CONF_DOI_PREFIXES = ['10.18653/', '10.1609/icwsm', '10.1609/aaai', '10.1609/aies', '10.1609/hcomp', '10.24963/', '10.21437/', '10.5555/', '10.63317/', '10.36190/'];
const CONF_WORDS = /\b(proceedings|conference|workshop|symposium|meeting|findings|ACL|EMNLP|NAACL|COLING|EACL|ICWSM|KDD|CVPR|ICCV|NeurIPS|ICML|ICLR|AAAI|IJCAI|WWW|CHI)\b/i;

function guessType(cand, ev) {
  const rec = cand.record || ev.doiRecord;
  if (rec && rec.type) {
    if (rec.type === 'paper-conference' || rec.type === 'proceedings-article') return 'conferencePaper';
    if (rec.type === 'article-journal') return 'journalArticle';
  }
  const doi = cand.doi;
  if (CONF_DOI_PREFIXES.some((p) => doi.startsWith(p))) return 'conferencePaper';
  if (/^10\.1145\/\d+\.\d+$/.test(doi)) return 'conferencePaper';      // ACM proceedings: <volume>.<paper>
  if (cand.journalRef && CONF_WORDS.test(cand.journalRef)) return 'conferencePaper';
  if (cand.journalRef) return 'journalArticle';
  return null;
}

export const publishedVersionRule = {
  id: 'published-version',
  summary: 'arXiv 预印本已有正式版',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (item.itemType !== 'preprint') return [];
    const ev = ctx.evidence || {};
    const cand = findPublishedCandidate(item, ev, ctx);
    if (cand && cand.via === 'arxiv-doi' && cand.exists === false) {
      // the DOI the authors put on arXiv is not registered (yet): say so, but offer nothing to apply
      const note = `arXiv 记录里填写了正式版 DOI（${cand.doi}），但 doi.org 目前查不到这个 DOI，可能是出版方还没有注册。${cand.journalRef ? `journal_ref：${cand.journalRef}。` : ''}暂不建议修改，之后再检查一次。`;
      return [buildSuggestion(item, ctx, {
        ruleId: 'published-version', severity: 'info', confidence: 0.5, defaultChecked: false, actionable: false,
        summary: '正式版 DOI 尚未注册',
        message: note,
        evidence: [{ source: 'arxiv-doi', url: `https://doi.org/${cand.doi}`, note }],
      })];
    }
    if (!cand || !cand.verified) return [];
    const toType = guessType(cand, ev);
    const rec = cand.record || (cand.via === 'doi-field' ? ev.doiRecord : null);
    const doi = cand.doi;
    const set = {};
    const venue = aaaiVenueForDoi(doi) || icwsmWorkshopVenueForDoi(doi);
    // where each venue value came from, for the message
    const sources = [];
    let container = '';
    if (toType) {
      set.DOI = doi;
      // 1. the formal version's own record; 2. a known DOI prefix (e.g. ICWSM workshop proceedings)
      container = (rec && rec.containerTitle) || '';
      if (container) sources.push('正式版 DOI 记录');
      else if (venue && venue.proceedingsTitle && toType === 'conferencePaper') {
        container = venue.proceedingsTitle;
        sources.push('DOI 前缀对应的论文集');
      }
      if (container) set[toType === 'conferencePaper' ? 'proceedingsTitle' : 'publicationTitle'] = container;
      if (toType === 'conferencePaper') {
        // the workshop named in journal_ref is more specific than a family-level conference name
        const fromRef = cand.via === 'arxiv-doi' ? workshopNameFromJournalRef(cand.journalRef) : '';
        const evt = (rec && rec.eventName) || fromRef || (venue && venue.conferenceName);
        if (evt) {
          set.conferenceName = evt;
          if (!(rec && rec.eventName) && fromRef) sources.push('arXiv journal_ref');
        }
        set.publisher = venue ? venue.publisher : '';        // the arXiv "repository" must not linger as publisher
      }
      if (rec && rec.year && rec.year !== yearOf(item.date) && cand.via !== 'doi-field') set.date = String(rec.year);
    }
    const arxivId = ctx.ids.arxivId;
    const viaText = {
      'doi-field': `DOI 字段本身是正式版 DOI（${doi}）`,
      'arxiv-doi': `arXiv 记录带有正式版 DOI（${doi}）${cand.journalRef ? `，journal_ref：${cand.journalRef}` : ''}`,
      'title-search': `标题检索到正式版记录（DOI ${doi}，标题相似度不低于 0.95，第一作者吻合，handle 存在）`,
    }[cand.via];
    return [buildSuggestion(item, ctx, {
      ruleId: 'published-version', severity: 'info', confidence: 0.8, defaultChecked: false,
      actionable: !!toType, toType: toType || undefined,
      summary: '已有正式版，建议改为正式出版物',
      message: `${viaText}。可把条目改成正式版元数据；原 arXiv 编号${arxivId ? ` ${arxivId} ` : ''}保留在 extra。${container ? (sources.length ? `出处取自：${[...new Set(sources)].join('、')}，请核对。` : '') : '论文集/期刊名称没有证据，改类型后请手动补填。'}${toType ? '' : '无法判断正式版的类型，请人工处理。'}`,
      set, forcePreserve: ['repository'],
      extraLines: arxivId ? [`arXiv: ${arxivId}`] : [],
      evidence: [{ source: cand.via, url: `https://doi.org/${doi}`, note: viaText }],
    })];
  },
};
