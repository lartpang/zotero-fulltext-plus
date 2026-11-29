// Helpers for the document worker's text output. DESIGN.md §5.1.8.

/**
 * @param {string} fulltext  getFulltext output; pages are separated by form feed
 * @returns {string[]}
 */
export function splitPages(fulltext) {
  if (fulltext === undefined || fulltext === null || fulltext === '') return [];
  return String(fulltext).split('\f');
}

const HEADER_LINE = /^(?:in\s+)?proceedings of\b|^findings of the\b|^\d{1,3}(?:st|nd|rd|th)\s+(?:annual|international|workshop|conference|joint)\b|^(?:accepted|published|submitted)\s+(?:at|in|to)\b|^(?:vol\.|volume)\s*\d|^(?:©|copyright)\b|^https?:\/\/|^arxiv:\s*\d|^preprint\b|^under review\b/i;

function isWord(w) {
  return Array.isArray(w) && w.length >= 14 && typeof w[w.length - 1] === 'string' && typeof w[0] === 'number';
}

function wordsOfLine(line) {
  if (!Array.isArray(line) || !line.length) return [];
  if (isWord(line[0])) return line;
  const out = [];
  for (const part of line) {
    if (Array.isArray(part) && part.length && isWord(part[0])) out.push(...part);
  }
  return out;
}

function findLines(node, depth) {
  if (!Array.isArray(node) || depth > 8) return null;
  if (node.length >= 5 && node.slice(0, 4).every((x) => typeof x === 'number') && Array.isArray(node[4])) return node[4];
  for (const child of node) {
    const r = findLines(child, depth + 1);
    if (r) return r;
  }
  return null;
}

/** Lines of one recognizer page: [{ text, fontSize, top, bottom, left, vertical }] in reading order. */
function pageLines(page) {
  const raw = Array.isArray(page) ? findLines(page[2], 0) || findLines(page, 0) : null;
  if (!raw) return [];
  const lines = [];
  for (const line of raw) {
    const words = wordsOfLine(line).filter((w) => String(w[13]).trim() !== '');
    if (!words.length) continue;
    const text = words.map((w) => String(w[13])).join(' ').replace(/\s+/g, ' ').trim();
    const left = Math.min(...words.map((w) => w[0]));
    const top = Math.min(...words.map((w) => w[1]));
    const right = Math.max(...words.map((w) => w[2]));
    const bottom = Math.max(...words.map((w) => w[3]));
    const fontSize = Math.round(Math.max(...words.map((w) => w[4])) * 2) / 2;
    const rotated = words.some((w) => Number(w[7]) !== 0);
    // vertical watermarks (arXiv side stamp): tall and narrow box holding several characters
    const vertical = rotated || ((bottom - top) > 2 * (right - left) && text.length > 4) ||
      (words.length >= 4 && words.every((w) => (w[3] - w[1]) > 1.5 * (w[2] - w[0])));
    lines.push({ text, fontSize, top, bottom, left, vertical });
  }
  return lines;
}

function joinLines(lines) {
  let out = '';
  for (const l of lines) {
    if (!out) out = l.text;
    else if (/[-‐‑]$/.test(out) && /^\p{Ll}/u.test(l.text) && /\p{L}[-‐‑]$/u.test(out)) out = out.slice(0, -1) + l.text;
    else out += ' ' + l.text;
  }
  return out.trim();
}

/**
 * Title candidates from the first page, largest font first.
 * @param {import('./types.mjs').PdfRecognizerData} data
 * @param {{ maxCandidates?: number }} [opts]
 * @returns {string[]}
 */
export function extractTitleCandidates(data, opts) {
  const max = (opts && opts.maxCandidates) || 3;
  const page = data && Array.isArray(data.pages) ? data.pages[0] : null;
  if (!page) return [];
  const lines = pageLines(page)
    .filter((l) => !l.vertical && !/^arxiv:\s*\d/i.test(l.text) && !/^\d{1,3}$/.test(l.text))
    .sort((a, b) => (a.top - b.top) || (a.left - b.left));
  if (!lines.length) return [];
  const maxFont = Math.max(...lines.map((l) => l.fontSize));
  const usable = lines.filter((l) => !(HEADER_LINE.test(l.text) && l.fontSize < maxFont));
  // group consecutive lines of (almost) equal font size into blocks
  const blocks = [];
  let cur = null;
  for (const l of usable) {
    if (cur) {
      const last = cur.lines[cur.lines.length - 1];
      const sameFont = Math.abs(l.fontSize - cur.fontSize) <= Math.max(0.6, cur.fontSize * 0.06);
      const gap = l.top - last.bottom;
      if (sameFont && gap < cur.fontSize * 1.8 && gap > -cur.fontSize) { cur.lines.push(l); continue; }
    }
    cur = { fontSize: l.fontSize, top: l.top, lines: [l] };
    blocks.push(cur);
  }
  const ranked = blocks
    .map((b) => ({ fontSize: b.fontSize, top: b.top, text: joinLines(b.lines) }))
    .filter((b) => b.text.length >= 8 && b.text.split(/\s+/).length >= 2)
    .sort((a, b) => (b.fontSize - a.fontSize) || (a.top - b.top));
  const out = [];
  for (const b of ranked) {
    if (!out.includes(b.text)) out.push(b.text);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * True for metadata titles that carry no information ('Microsoft Word - x.docx', 'untitled', digits).
 * @param {string} s
 * @returns {boolean}
 */
export function isJunkPdfTitle(s) {
  const t = String(s === undefined || s === null ? '' : s).trim();
  if (t.length < 8) return true;
  if (/^[\d\s._\-/]+$/.test(t)) return true;
  if (/^(?:untitled|no title|unknown|none|null)\b/i.test(t)) return true;
  if (/^microsoft (?:word|powerpoint|excel|publisher)\b/i.test(t)) return true;
  if (/^powerpoint presentation$/i.test(t)) return true;
  if (/\.(?:docx?|pptx?|xlsx?|tex|pdf|indd|dvi|ps|rtf|odt|dot)\s*$/i.test(t)) return true;
  if (/^(?:title|document|paper|manuscript|main|article|abstract|slide|output|final|draft)[\s_\-]*\d*$/i.test(t)) return true;
  if (/^[A-Za-z]:\\|^\//.test(t)) return true;
  return false;
}
