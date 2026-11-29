// Title normalisation and similarity (also used by W2). DESIGN.md §5.1.5.
// Pure ECMAScript: no host objects.

const LIGATURES = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };
const SPECIAL_LETTERS = { 'ß': 'ss', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'đ': 'd', 'ł': 'l', 'ı': 'i', 'ð': 'd', 'þ': 'th' };
const STOPWORDS = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'for', 'and', 'to', 'with', 'by', 'at', 'from', 'as', 'or', 'via']);
const STOP_WEIGHT = 0.5;

function stripLatex(s) {
  let t = s;
  // \"{o}  \'e  {\"o}  \'{\i}
  t = t.replace(/\\["'`^~=.]\s*\{?\s*\\?([A-Za-z])\s*\}?/g, '$1');
  // \v{s}  \c{c}  \u{g}  \H{o}  \k{a}  \r{a}
  t = t.replace(/\\[uvHckr]\s*\{\s*([A-Za-z])\s*\}/g, '$1');
  t = t.replace(/\\(ss|ae|AE|oe|OE|aa|AA|o|O|l|L|i|j)(?![A-Za-z])/g, (_m, c) => ({ ss: 'ss', ae: 'ae', AE: 'AE', oe: 'oe', OE: 'OE', aa: 'a', AA: 'A', o: 'o', O: 'O', l: 'l', L: 'L', i: 'i', j: 'j' }[c]));
  t = t.replace(/\\[A-Za-z]+\s*/g, '');       // other commands (\textit{x} -> {x})
  t = t.replace(/\\(.)/g, '$1');               // \& \% \_ ...
  t = t.replace(/[{}$]/g, '');
  return t;
}

/**
 * Canonical comparison form of a title.
 * @param {string} s
 * @returns {string}
 */
export function normalizeTitle(s) {
  if (s === undefined || s === null) return '';
  let t = String(s);
  t = t.replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c]);
  if (t.indexOf('\\') !== -1 || t.indexOf('{') !== -1) t = stripLatex(t);
  t = t.normalize('NFKD').replace(/\p{M}+/gu, '');
  t = t.toLowerCase();
  t = t.replace(/[ßøæœđłıðþ]/g, (c) => SPECIAL_LETTERS[c]);
  // apostrophes inside words vanish: don't -> dont
  t = t.replace(/(\p{L})['‘’ʼ`´](\p{L})/gu, '$1$2');
  // everything that is not a letter or digit becomes a space (covers quotes, dashes, punctuation)
  t = t.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return t.trim().replace(/\s+/g, ' ');
}

/**
 * @param {string} s
 * @param {{ dropStopwords?: boolean }} [opts]
 * @returns {string[]}
 */
export function tokenize(s, opts) {
  const n = normalizeTitle(s);
  if (!n) return [];
  const toks = n.split(' ');
  if (opts && opts.dropStopwords) return toks.filter((t) => !STOPWORDS.has(t));
  return toks;
}

/**
 * Re-joins words broken at line ends ("detec-\ntion" -> "detection") and turns newlines into spaces.
 * @param {string} text
 * @returns {string}
 */
export function dehyphenate(text) {
  if (!text) return '';
  return String(text)
    .replace(/(\p{L})[-­‐‑]\s*[\r\n\f]+\s*(\p{Ll})/gu, '$1$2')
    .replace(/­/g, '')
    .replace(/\s*[\r\n\f]+\s*/g, ' ');
}

// ---------------------------------------------------------------------------
// token-level similarity (weighted LCS Dice)
// ---------------------------------------------------------------------------

function weightOf(tok) {
  return STOPWORDS.has(tok) ? STOP_WEIGHT : 1;
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      const c = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
    }
    const t = prev; prev = cur; cur = t;
  }
  return prev[n];
}

/** Tokens count as equal if identical, or (len >= 6) within edit-similarity 0.85 (OCR noise, plurals of long words). */
function tokensEqual(a, b) {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (la < 6 || lb < 6 || Math.abs(la - lb) > 2 || a.charCodeAt(0) !== b.charCodeAt(0)) return false;
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return false;
  return 1 - levenshtein(a, b) / Math.max(la, lb) >= 0.85;
}

/**
 * Weighted LCS between a[0..n) and b[bs..be) with eq(i, j) on absolute indexes.
 * Returns the Dice score and the matched / total weights of `a`.
 */
function lcsDice(a, wa, n, b, wb, bs, be, eq) {
  const m = be - bs;
  if (n === 0 || m === 0) return { dice: 0, coverage: 0 };
  // Sharing only stopwords ("of the in") is no similarity at all.
  let anyContent = false;
  for (let i = 0; i < n && !anyContent; i++) {
    if (wa[i] !== 1) continue;
    for (let j = bs; j < be; j++) {
      if (wb[j] === 1 && eq(i, j)) { anyContent = true; break; }
    }
  }
  if (!anyContent) return { dice: 0, coverage: 0 };
  let totalA = 0;
  for (let i = 0; i < n; i++) totalA += wa[i];
  let totalB = 0;
  for (let j = bs; j < be; j++) totalB += wb[j];
  let prev = new Array(m + 1).fill(0);
  let cur = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    cur[0] = 0;
    for (let j = 1; j <= m; j++) {
      let best = prev[j] > cur[j - 1] ? prev[j] : cur[j - 1];
      if (eq(i - 1, bs + j - 1)) {
        const v = prev[j - 1] + (wa[i - 1] + wb[bs + j - 1]) / 2;
        if (v > best) best = v;
      }
      cur[j] = best;
    }
    const t = prev; prev = cur; cur = t;
  }
  return { dice: (2 * prev[m]) / (totalA + totalB), coverage: prev[m] / totalA };
}

/**
 * Symmetric similarity of two titles in [0, 1].
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function titleSimilarity(a, b) {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.replace(/ /g, '') === nb.replace(/ /g, '')) return 1; // "multi-level" vs "multilevel"
  const ta = na.split(' ');
  const tb = nb.split(' ');
  const wa = ta.map(weightOf);
  const wb = tb.map(weightOf);
  const s = lcsDice(ta, wa, ta.length, tb, wb, 0, tb.length, (i, j) => tokensEqual(ta[i], tb[j]));
  return Math.round(s.dice * 1e6) / 1e6;
}

function bestWindow(titleTokens, textTokens, eq) {
  const n = titleTokens.length;
  const wa = titleTokens.map(weightOf);
  const wb = textTokens.map(weightOf);
  const minLen = Math.max(1, Math.ceil(n * 0.7));
  const maxLen = Math.max(minLen, Math.floor(n * 1.3));
  let best = 0;
  let bestStart = 0;
  let bestEnd = 0;
  for (let s = 0; s < textTokens.length; s++) {
    for (let len = minLen; len <= maxLen && s + len <= textTokens.length; len++) {
      const r = lcsDice(titleTokens, wa, n, textTokens, wb, s, s + len, (i, j) => eq(i, j));
      // A window that covers well under 70% of the title is a scattered partial hit: damp it.
      const sc = r.coverage >= 0.7 ? r.dice : r.dice * (r.coverage / 0.7);
      if (sc > best) { best = sc; bestStart = s; bestEnd = s + len; }
    }
  }
  return { score: best, start: bestStart, end: bestEnd };
}

function searchInTokens(titleTokens, textTokens) {
  if (!titleTokens.length || !textTokens.length) return { score: 0, snippet: '' };
  // precompute token equality once
  const cache = new Map();
  const eqFor = (tt) => (i, j) => {
    const key = i * 100003 + j;
    let v = cache.get(key);
    if (v === undefined) { v = tokensEqual(tt[i], textTokens[j]); cache.set(key, v); }
    return v;
  };
  const w = bestWindow(titleTokens, textTokens, eqFor(titleTokens));
  return { score: w.score, snippet: textTokens.slice(w.start, w.end).join(' '), tokens: titleTokens };
}

/**
 * Finds the continuous word window in the first `maxChars` characters of `text` that best matches `title`.
 * Window length is 70%..130% of the title word count. When the title has a subtitle (contains ':'),
 * a hit on the main title alone is capped at 0.9.
 * @param {string} title
 * @param {string} text
 * @param {{ maxChars?: number }} [opts]
 * @returns {{ score: number, snippet: string }}
 */
export function matchTitleInText(title, text, opts) {
  const maxChars = (opts && opts.maxChars) || 3000;
  const head = String(text || '').slice(0, maxChars);
  if (!head.trim() || !normalizeTitle(title)) return { score: 0, snippet: '' };
  // Two renderings of line-end hyphens: joined ("detec-\ntion") and kept as a separator ("multi-\nlevel").
  const variants = [normalizeTitle(dehyphenate(head)), normalizeTitle(head.replace(/\s*[\r\n\f]+\s*/g, ' '))];
  const seen = new Set();
  const textVariants = [];
  for (const v of variants) {
    if (v && !seen.has(v)) { seen.add(v); textVariants.push(v.split(' ')); }
  }
  const fullTokens = tokenize(title);
  const rawTitle = String(title);
  const colon = rawTitle.indexOf(':');
  const mainTokens = colon > 0 ? tokenize(rawTitle.slice(0, colon)) : null;
  let best = { score: 0, snippet: '' };
  for (const tt of textVariants) {
    const full = searchInTokens(fullTokens, tt);
    if (full.score > best.score) best = { score: full.score, snippet: full.snippet };
    if (mainTokens && mainTokens.length >= 2 && mainTokens.length < fullTokens.length) {
      const main = searchInTokens(mainTokens, tt);
      const capped = Math.min(0.9, main.score);
      if (capped > best.score) best = { score: capped, snippet: main.snippet };
    }
  }
  return { score: Math.round(best.score * 1e6) / 1e6, snippet: best.snippet };
}
