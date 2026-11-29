// Fulltext Plus — W2: recognise proceedings volumes and plan how to cut single papers out of them.
// Pure module; W1's text.mjs is injected via opts.deps.text. Page indexes are 0-based and inclusive.

/** @typedef {import('../core/types.mjs').LocalPdfInfo} LocalPdfInfo */
/** @typedef {import('../core/types.mjs').ItemSnapshot} ItemSnapshot */
/** @typedef {import('../core/types.mjs').VolumeSegment} VolumeSegment */

export const VOLUME_KEYWORDS = /\b(Proceedings|Lecture Notes|LNCS|LNAI|Volume|Workshop)\b/i;
const START_CHARS = 600;
const FIXED_CAP_PAGES = 40;

const isRegular = (item) => item && !['attachment', 'note', 'annotation'].includes(item.itemType);

function cfg(opts = {}) {
  return {
    accept: opts.accept ?? 0.85,
    volumeMinPages: opts.volumeMinPages ?? 40,
    deps: opts.deps,
  };
}

/** Table-of-contents pages list many titles followed by page numbers; they must not count as article starts. */
export function isTocPage(pageText) {
  const t = String(pageText || '');
  const lines = t.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const numbered = lines.filter((l) => /(?:\.{3,}|\s)\d{1,4}$/.test(l)).length;
  return (/\bcontents\b/i.test(t) && numbered >= 5) || numbered >= 10;
}

/**
 * Items whose title starts in the first 600 characters of each page.
 * A cheap token-overlap pre-filter keeps this fast for large libraries.
 * @returns {Array<Array<{itemKey: string, score: number}>>}
 */
export function pageStartMatches(info, items, opts = {}) {
  const { accept, deps } = cfg(opts);
  const text = deps.text;
  const titleTokens = items.map((it) => new Set(text.tokenize(it.title || '')));
  const out = [];
  for (let p = 0; p < info.pages.length; p++) {
    const head = String(info.pages[p] || '').slice(0, START_CHARS * 2);
    const hits = [];
    if (head.trim() && !isTocPage(info.pages[p])) {
      const words = new Set(text.tokenize(text.dehyphenate(head.slice(0, START_CHARS))));
      for (let i = 0; i < items.length; i++) {
        const need = titleTokens[i];
        if (need.size < 2) continue;
        let present = 0;
        for (const w of need) if (words.has(w)) present++;
        if (present / need.size < 0.6) continue;
        const { score } = text.matchTitleInText(items[i].title, head, { maxChars: START_CHARS });
        if (score >= accept) hits.push({ itemKey: items[i].key, score });
      }
    }
    out.push(hits);
  }
  return out;
}

/** Earliest page where an item's title starts (pages that match >= 2 titles are treated as index pages). */
function startPages(info, items, opts) {
  const matches = pageStartMatches(info, items, opts);
  /** @type {Map<string, {index: number, score: number}>} */
  const starts = new Map();
  matches.forEach((hits, index) => {
    if (hits.length !== 1) return;
    const { itemKey, score } = hits[0];
    if (!starts.has(itemKey)) starts.set(itemKey, { index, score });
  });
  return starts;
}

/**
 * Does this PDF look like a whole proceedings volume rather than one paper?
 * Needs: totalPages >= volumeMinPages and either volume keywords in the metadata title / first page, or (with full text)
 * the start pages of >= 2 different library items. A document whose first page is itself an item's title page is a single paper.
 * @param {LocalPdfInfo} info
 * @param {{volumeMinPages?: number, accept?: number, items?: ItemSnapshot[], deps?: {text: any}}} [opts]
 * @returns {{isVolume: boolean, reason: string}}
 */
export function looksLikeVolume(info, opts = {}) {
  const { accept, volumeMinPages, deps } = cfg(opts);
  if (!info || info.totalPages < volumeMinPages) return { isVolume: false, reason: `页数少于 ${volumeMinPages}` };
  const items = (opts.items || []).filter(isRegular);
  const meta = String((info.pdfMetadata && info.pdfMetadata.Title) || '');
  const first = String((info.pages && info.pages[0]) || '');
  const keyword = VOLUME_KEYWORDS.exec(meta) || VOLUME_KEYWORDS.exec(first.slice(0, 2000));

  if (info.fullTextExtracted && deps && items.length) {
    const starts = startPages(info, items, { accept, deps });
    const firstPageIsPaper = [...starts.values()].some((s) => s.index === 0);
    if (starts.size >= 2 && !firstPageIsPaper) return { isVolume: true, reason: `全文中找到 ${starts.size} 篇不同条目的起始页` };
    if (starts.size >= 1 && keyword && !firstPageIsPaper) {
      return { isVolume: true, reason: `首页或元数据含“${keyword[0]}”，并在全文中找到 ${starts.size} 篇条目的起始页` };
    }
    return { isVolume: false, reason: starts.size ? '首页就是单篇论文的标题页' : '全文中没有找到条目的起始页' };
  }
  if (keyword) {
    if (deps && items.length && first) {
      let best = 0;
      for (const it of items) best = Math.max(best, deps.text.matchTitleInText(it.title, first).score);
      if (best >= accept) return { isVolume: false, reason: '首页就是单篇论文的标题页' };
    }
    return { isVolume: true, reason: `页数 ${info.totalPages}，元数据标题或首页含“${keyword[0]}”（需提取全文确认）` };
  }
  return { isVolume: false, reason: '没有论文集特征' };
}

const PAGES_RE = /^\D*(\d+)\s*[-–—]\s*\D*(\d+)\s*$/;

/** Printed page numbers found in the first/last two non-empty lines of a page. */
export function printedNumbers(pageText) {
  const lines = String(pageText || '').split(/\n/).map((l) => l.trim()).filter(Boolean);
  const edge = [...lines.slice(0, 2), ...lines.slice(-2)];
  const out = new Set();
  for (const l of edge) {
    const head = /^(\d{1,4})(?:\s|$)/.exec(l);
    const tail = /(?:^|\s)(\d{1,4})$/.exec(l);
    if (head) out.add(Number(head[1]));
    if (tail) out.add(Number(tail[1]));
  }
  return out;
}

/**
 * Cut plan for the items found inside a volume: start page = first page whose first 600 characters contain the title;
 * end page = (1) `pages` field length, checked against printed page numbers, (2) the page before the next paper's start,
 * (3) a 40-page cap with a lower score.
 * Needs the text of every page (info.fullTextExtracted); returns [] otherwise.
 * @param {LocalPdfInfo} info
 * @param {ItemSnapshot[]} items
 * @param {{accept?: number, deps: {text: any}}} opts
 * @returns {VolumeSegment[]}
 */
export function planVolumeSegments(info, items, opts) {
  if (!info || !info.fullTextExtracted) return [];
  const regular = (items || []).filter(isRegular);
  const starts = startPages(info, regular, opts);
  const byKey = new Map(regular.map((it) => [it.key, it]));
  // one segment per start page: the better match wins
  const owner = new Map();
  for (const [key, s] of starts) {
    const cur = owner.get(s.index);
    if (!cur || s.score > cur.score) owner.set(s.index, { key, score: s.score });
  }
  const ordered = [...owner.entries()].sort((a, b) => a[0] - b[0]).map(([index, v]) => ({ index, key: v.key, score: v.score }));
  const last = info.totalPages - 1;
  const segments = [];
  ordered.forEach((cur, i) => {
    const item = byKey.get(cur.key);
    const nextStart = i + 1 < ordered.length ? ordered[i + 1].index : null;
    let end = null;
    let method = null;
    let score = cur.score;

    const m = PAGES_RE.exec(String((item && item.pages) || ''));
    if (m && Number(m[2]) >= Number(m[1]) && Number(m[2]) - Number(m[1]) < 300) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      let e = Math.min(cur.index + (b - a), last);
      const startOk = printedNumbers(info.pages[cur.index]).has(a);
      let endOk = printedNumbers(info.pages[e]).has(b);
      if (!endOk && startOk) {
        for (let d = 1; d <= 3 && !endOk; d++) {
          for (const cand of [e - d, e + d]) {
            if (cand > cur.index && cand <= last && printedNumbers(info.pages[cand]).has(b)) { e = cand; endOk = true; break; }
          }
        }
      }
      end = e;
      method = startOk || endOk ? 'printed-page-numbers' : 'pages-field';
      if (method === 'printed-page-numbers') score = Math.min(1, score + 0.05);
      if (nextStart !== null && end >= nextStart) { end = nextStart - 1; method = 'next-title'; }
    }
    if (end === null && nextStart !== null) { end = nextStart - 1; method = 'next-title'; }
    if (end === null) { end = Math.min(cur.index + FIXED_CAP_PAGES - 1, last); method = 'fixed-cap'; score *= 0.8; }
    if (end < cur.index) end = cur.index;
    segments.push({ itemKey: cur.key, startIndex: cur.index, endIndex: end, score, method });
  });
  return segments;
}
