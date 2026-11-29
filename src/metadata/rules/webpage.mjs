// Rule webpage (offline): model cards and documentation pages filed as document/report/blogPost.
import { buildSuggestion, str } from './util.mjs';

const FROM_TYPES = new Set(['document', 'report', 'blogPost']);
const HF_RESERVED = new Set(['datasets', 'spaces', 'models', 'docs', 'blog', 'papers', 'collections', 'organizations',
  'posts', 'tasks', 'learn', 'join', 'login', 'pricing', 'enterprise', 'chat', 'api', 'new', 'settings', 'docs']);

function parseUrl(u) {
  try { return new URL(u); } catch { return null; }
}

export const webpageRule = {
  id: 'webpage',
  summary: '模型卡或文档页应为 webpage',
  offline: true,
  needs: [],
  evaluate(item, ctx) {
    if (!FROM_TYPES.has(item.itemType)) return [];
    const u = parseUrl(str(item.url));
    if (u && /\.pdf$/i.test(u.pathname)) return [];                  // a PDF is a document/report, not a page
    const host = u ? u.hostname.toLowerCase() : '';
    const segs = u ? u.pathname.split('/').filter(Boolean) : [];
    let site = '';
    let why = '';
    if (/(^|\.)huggingface\.co$/.test(host) && segs.length >= 2 && !HF_RESERVED.has(segs[0].toLowerCase())) {
      site = 'Hugging Face'; why = 'url 是 Hugging Face 模型页面';
    } else if (host === 'developers.openai.com' || (host === 'platform.openai.com' && segs[0] === 'docs')) {
      site = 'OpenAI API Documentation'; why = 'url 是 OpenAI 开发者文档站点';
    } else if (/^docs\./.test(host) || /\.readthedocs\.io$/.test(host)) {
      site = host; why = 'url 是文档站点';
    }
    if (!site && /\bmodel card\b/i.test(str(item.title))) { site = host || ''; why = '标题含 Model Card'; }
    if (!why) return [];
    const set = site ? { websiteTitle: site } : {};
    return [buildSuggestion(item, ctx, {
      ruleId: 'webpage', severity: 'warning', confidence: 0.8, toType: 'webpage',
      summary: '模型卡或文档页应为 webpage',
      message: `${why}，不是正式出版物，类型应为 webpage${site ? `（websiteTitle=${site}）` : ''}。`,
      set,
    })];
  },
};
