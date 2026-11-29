// Fulltext Plus — W2: match local PDF files to library items (first-page DOI / arXiv id / title, PDF metadata, file name)
// and recognise whole proceedings volumes. Pure module; W1's text.mjs/ids.mjs are injected via opts.deps.

import { looksLikeVolume, planVolumeSegments } from './volume.mjs';

/** @typedef {import('../core/types.mjs').LocalPdfInfo} LocalPdfInfo */
/** @typedef {import('../core/types.mjs').ItemSnapshot} ItemSnapshot */
/** @typedef {import('../core/types.mjs').FolderMatch} FolderMatch */

const isRegular = (item) => item && !['attachment', 'note', 'annotation'].includes(item.itemType);
const hasPdf = (item) => Array.isArray(item._attachments) && item._attachments.some((a) => a && a.contentType === 'application/pdf');

const JUNK_TITLE = /^(untitled|microsoft word|document\d*|paper|manuscript|proceedings|pdf|title)\b|\.(docx?|tex|pdf|dvi|indd|ps|odt)$/i;
export function isJunkPdfTitle(t) {
  const s = String(t || '').trim();
  return s.length < 8 || JUNK_TITLE.test(s) || /^[\d\W_]+$/.test(s);
}

/** @param {{pages?: string[]}} info */
export function needsFullText(info, opts = {}) {
  const min = opts.volumeMinPages ?? 40;
  return !!info && info.totalPages >= min && !info.fullTextExtracted;
}

function lastNameOf(item) {
  const creators = Array.isArray(item.creators) ? item.creators : [];
  const c = creators.find((x) => x && x.creatorType === 'author') || creators[0];
  if (!c) return '';
  const raw = (c.lastName || c.name || '').trim();
  return raw.split(/\s+/).pop() || '';
}
const yearOf = (d) => { const m = /(?:^|\D)(1[5-9]\d\d|20\d\d)(?!\d)/.exec(String(d || '')); return m ? m[1] : ''; };

/**
 * Score one file against one item.
 * @returns {{score: number, method: FolderMatch['method']}}
 */
function scoreFile(file, item, ctx) {
  const { text, ids, accept } = ctx;
  const f = file;
  let best = { score: 0, rank: 0, method: null };
  const ID = new Set(['doi-in-text', 'arxiv-in-text']);
  const take = (score, method) => { if (score > best.score) best = { score, rank: ID.has(method) ? score + 1 : score, method }; };

  // 1. identifiers in the first pages
  if (item.doi && f.dois.has(item.doi)) take(1.0, 'doi-in-text');
  if (item.arxivId && f.arxivIds.has(item.arxivId)) take(0.99, 'arxiv-in-text');

  // 2. titles
  const need = item.titleTokens;
  if (need.size) {
    const overlap = (set) => { let n = 0; for (const w of need) if (set.has(w)) n++; return n / need.size; };
    if (overlap(f.firstTokens) >= 0.5) take(text.matchTitleInText(item.title, f.firstText).score, 'first-page-title');
    for (const c of f.candidates) {
      if (overlap(c.tokens) >= 0.5) take(text.titleSimilarity(item.title, c.raw), 'first-page-title');
    }
    if (f.metaTitle && overlap(f.metaTokens) >= 0.5) take(text.titleSimilarity(item.title, f.metaTitle), 'pdf-metadata-title');
  }

  // bonuses for author surname / year on the first page (title-based evidence only). The reported score is capped at 1;
  // `rank` keeps the uncapped value so that duplicates with identical titles can still be told apart.
  if (best.method === 'first-page-title' || best.method === 'pdf-metadata-title') {
    if (best.score >= 0.5) {
      let b = best.score;
      if (item.surname && f.firstTokens.has(item.surname)) b += 0.03;
      if (item.year && f.firstText.includes(item.year)) b += 0.02;
      best.rank = b;
      best.score = Math.min(1, b);
    }
  }

  // 3. file name: corroboration only, never above 0.7
  if (item.titleTokens.size) {
    let n = 0;
    for (const w of need) if (f.nameTokens.has(w)) n++;
    const ratio = n / need.size;
    let fn = ratio >= 0.5 ? text.titleSimilarity(item.title, f.nameText) * 0.7 : 0;
    if (item.surname && item.year && f.nameTokens.has(item.surname) && f.nameText.includes(item.year)) fn = Math.max(fn, 0.55);
    fn = Math.min(0.7, fn);
    if (fn > best.score) best = { score: fn, rank: fn, method: 'filename' };
  }
  return best;
}

/**
 * @param {LocalPdfInfo[]} files
 * @param {ItemSnapshot[]} items
 * @param {{deps: {text: any, ids: any}, accept?: number, ambiguousDelta?: number, volumeMinPages?: number}} opts
 * @returns {FolderMatch[]}
 */
export function matchFolder(files, items, opts) {
  const { deps } = opts;
  const accept = opts.accept ?? 0.85;
  const delta = opts.ambiguousDelta ?? 0.03;
  const volumeMinPages = opts.volumeMinPages ?? 40;
  const text = deps.text;
  const ids = deps.ids;
  const regular = (items || []).filter(isRegular);

  const itemInfos = regular.map((item) => {
    const id = ids.extractIdentifiers(item);
    return {
      item, key: item.key, title: item.title || '', doi: id.doi, arxivId: id.arxivId,
      titleTokens: new Set(text.tokenize(item.title || '')),
      surname: text.normalizeTitle(lastNameOf(item)),
      year: yearOf(item.date),
      hasPdf: hasPdf(item),
    };
  });

  const results = new Array(files.length);
  const fileInfos = files.map((info) => {
    const pages = Array.isArray(info.pages) ? info.pages : [];
    const firstText = pages[0] || '';
    const early = `${pages[0] || ''}\n${pages[1] || ''}`;
    const metaTitle = info.pdfMetadata && !isJunkPdfTitle(info.pdfMetadata.Title) ? String(info.pdfMetadata.Title).trim() : '';
    const nameText = text.normalizeTitle(String(info.fileName || '').replace(/\.pdf$/i, '').replace(/[_]+/g, ' '));
    return {
      info,
      firstText,
      firstTokens: new Set(text.tokenize(text.dehyphenate(firstText.slice(0, 3000)))),
      dois: new Set(ids.findDoisInText(early).map((d) => d.toLowerCase())),
      arxivIds: new Set(ids.findArxivIdsInText(early)),
      candidates: (info.titleCandidates || []).filter(Boolean).map((raw) => ({ raw, tokens: new Set(text.tokenize(raw)) })),
      metaTitle,
      metaTokens: new Set(text.tokenize(metaTitle)),
      nameText,
      nameTokens: new Set(nameText ? nameText.split(' ') : []),
    };
  });

  // volumes first: they are cut into segments instead of being matched one-to-one
  const isVolume = new Array(files.length).fill(false);
  files.forEach((info, i) => {
    if (info.totalPages < volumeMinPages) return;
    const v = looksLikeVolume(info, { items: regular, deps, accept, volumeMinPages });
    if (!v.isVolume) return;
    const segments = planVolumeSegments(info, regular, { accept, deps });
    isVolume[i] = true;
    results[i] = {
      path: info.path, status: 'volume', itemKey: null, score: segments.reduce((m, s) => Math.max(m, s.score), 0),
      method: null, alternatives: [],
      volume: { totalPages: info.totalPages, reason: v.reason, segments },
      message: info.fullTextExtracted ? `整卷论文集：识别出 ${segments.length} 篇条目` : '疑似整卷论文集，需要提取全部页文本后再确定切分页',
    };
  });

  // scores for the other files
  const scored = files.map((info, fi) => {
    if (isVolume[fi]) return null;
    return itemInfos.map((it) => ({ itemKey: it.key, ...scoreFile(fileInfos[fi], it, { text, ids, accept }) }))
      .filter((s) => s.score > 0).sort((a, b) => b.rank - a.rank);
  });

  // ambiguity: two items within `delta` of each other, both accepted. An identifier found on the page (DOI / arXiv id) is
  // decisive: it is only ambiguous when a second item carries the very same identifier (duplicate library entries).
  const ID_METHODS = new Set(['doi-in-text', 'arxiv-in-text']);
  const ambiguous = new Array(files.length).fill(false);
  scored.forEach((list, fi) => {
    if (!list || list.length < 2) return;
    const [a, b] = list;
    if (a.score < accept || b.score < accept) return;
    if (ID_METHODS.has(a.method)) { if (ID_METHODS.has(b.method) && a.rank - b.rank < delta) ambiguous[fi] = true; return; }
    if (a.rank - b.rank < delta) ambiguous[fi] = true;
  });

  // greedy one-to-one assignment by score
  const pairs = [];
  scored.forEach((list, fi) => {
    if (!list || ambiguous[fi]) return;
    for (const s of list) if (s.score >= accept) pairs.push({ fi, ...s });
  });
  pairs.sort((a, b) => b.rank - a.rank || a.fi - b.fi);
  const fileTaken = new Map();
  const itemTaken = new Map();
  for (const p of pairs) {
    if (fileTaken.has(p.fi) || itemTaken.has(p.itemKey)) continue;
    fileTaken.set(p.fi, p);
    itemTaken.set(p.itemKey, p.fi);
  }
  const infoByKey = new Map(itemInfos.map((it) => [it.key, it]));

  files.forEach((info, fi) => {
    if (isVolume[fi]) return;
    const list = scored[fi];
    const alternatives = (taken) => list.filter((s) => s.itemKey !== taken).slice(0, 3)
      .filter((s) => s.score >= 0.5).map((s) => ({ itemKey: s.itemKey, score: s.score }));
    const top = list[0];
    if (ambiguous[fi]) {
      results[fi] = {
        path: info.path, status: 'ambiguous', itemKey: null, score: top.score, method: top.method,
        alternatives: alternatives(null), message: '有多个得分接近的候选条目，请手动选择',
      };
      return;
    }
    const got = fileTaken.get(fi);
    if (got) {
      const it = infoByKey.get(got.itemKey);
      results[fi] = {
        path: info.path, status: it.hasPdf ? 'item-has-pdf' : 'matched', itemKey: got.itemKey, score: got.score, method: got.method,
        alternatives: alternatives(got.itemKey),
        message: it.hasPdf ? '该条目已有 PDF 附件，默认不挂载' : undefined,
      };
      if (results[fi].message === undefined) delete results[fi].message;
      return;
    }
    const claimedBy = top && top.score >= accept ? itemTaken.get(top.itemKey) : undefined;
    results[fi] = {
      path: info.path, status: 'unmatched', itemKey: null, score: top ? top.score : 0, method: top ? top.method : null,
      alternatives: alternatives(null),
      message: claimedBy !== undefined ? `该条目已被文件“${files[claimedBy].fileName || files[claimedBy].path}”匹配` : '没有足够相似的条目',
    };
  });
  return results;
}
