// Response classification: PDF magic bytes, content types, bot-check detection, link extraction.
// DESIGN.md §5.1.7. Detection only: nothing here tries to get past a challenge (red line 2).

/**
 * @param {Uint8Array} bytes
 * @returns {{ isPdf: boolean, offset: number }} '%PDF-' within the first 1024 bytes
 */
export function sniffPdf(bytes) {
  if (!bytes || !bytes.length) return { isPdf: false, offset: -1 };
  const limit = Math.min(bytes.length, 1024) - 4;
  for (let i = 0; i < limit; i++) {
    if (bytes[i] === 0x25 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x44 && bytes[i + 3] === 0x46 && bytes[i + 4] === 0x2d) {
      return { isPdf: true, offset: i };
    }
  }
  return { isPdf: false, offset: -1 };
}

const PDF_CONTENT_TYPES = new Set(['application/pdf', 'application/x-pdf', 'application/octet-stream', 'binary/octet-stream', '']);

/** @param {string} ct */
export function isAcceptablePdfContentType(ct) {
  const base = String(ct || '').split(';')[0].trim().toLowerCase();
  return PDF_CONTENT_TYPES.has(base);
}

/**
 * Decodes a response body; the charset parameter wins, otherwise UTF-8 (never throws).
 * @param {Uint8Array} bytes
 * @param {string} contentType
 * @returns {string}
 */
export function decodeText(bytes, contentType) {
  const m = /charset\s*=\s*["']?([\w.:-]+)/i.exec(String(contentType || ''));
  const label = m ? m[1] : 'utf-8';
  try {
    return new TextDecoder(label, { fatal: false }).decode(bytes);
  } catch (_e) {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

// --- challenge detection -----------------------------------------------------------

const CAPTCHA_WIDGET = /g-recaptcha|grecaptcha|recaptcha\/api|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com\/turnstile|data-sitekey/i;
const CAPTCHA_PHRASE = /verify (?:that )?you(?: a|')?re (?:a )?human|verify you are (?:a )?human|confirm you are (?:a )?human|not a robot|are you a robot|unusual traffic|automated quer(?:y|ies)|complete the security check|press (?:&amp;|&|and) hold|prove you(?:'| a)?re (?:not a )?(?:robot|human)/i;

function snippet(text, re) {
  const m = re.exec(text);
  if (!m) return '';
  const start = Math.max(0, m.index - 20);
  return text.slice(start, Math.min(text.length, m.index + m[0].length + 40)).replace(/\s+/g, ' ').trim();
}

function metaRefreshTarget(text) {
  const m = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/i.exec(text);
  if (!m) return null;
  const c = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(m[0]);
  return c ? (c[1] !== undefined ? c[1] : c[2]) : null;
}

/**
 * Identifies bot checks and CAPTCHA walls. Plain 404s, login pages and paywalls return null.
 * @param {{ status: number, headers: Object<string,string>, contentType: string, text: string, url: string }} r
 * @returns {null | { kind: 'anubis'|'cloudflare'|'akamai'|'datadome'|'perimeterx'|'captcha'|'meta-refresh'|'other', evidence: string }}
 */
export function detectChallenge(r) {
  const status = Number(r && r.status) || 0;
  const headers = {};
  for (const [k, v] of Object.entries((r && r.headers) || {})) headers[k.toLowerCase()] = String(v);
  const text = String((r && r.text) || '').slice(0, 300000);
  const ct = String((r && r.contentType) || '').toLowerCase();
  const looksHtml = ct === '' || /html|xml|text/.test(ct) || /^\s*<(?:!doctype|html|head|body|meta|script)/i.test(text);

  // Header-only signals (work even when the body is not text).
  if (/challenge/i.test(headers['cf-mitigated'] || '')) return { kind: 'cloudflare', evidence: 'header cf-mitigated: challenge' };
  if (headers['x-datadome'] !== undefined || /datadome/i.test(headers['x-dd-b'] || '') || (/datadome/i.test(headers['server'] || ''))) {
    if (status === 403 || status === 429) return { kind: 'datadome', evidence: 'header x-datadome' };
  }
  if (headers['x-px-blocked'] !== undefined || headers['x-perimeterx'] !== undefined) return { kind: 'perimeterx', evidence: 'header x-px' };
  if (!looksHtml || !text) return null;

  let m;
  // Anubis (Techaro proof-of-work wall)
  if ((m = /making sure you(?:'|&#0?39;|&apos;|’)re not a bot/i.exec(text))) return { kind: 'anubis', evidence: snippet(text, /making sure you/i) };
  if (/\/\.within\.website\//i.test(text)) return { kind: 'anubis', evidence: '/.within.website/' };
  if (text.length < 40000 && /anubis/i.test(text) && /anubis[_-]?(?:challenge|version|base_prefix|public_url)|protected by anubis|techaro/i.test(text)) {
    return { kind: 'anubis', evidence: snippet(text, /anubis/i) };
  }

  // Cloudflare
  if (/<title>\s*just a moment\.\.\.\s*<\/title>/i.test(text) || /<title>\s*attention required!\s*\|\s*cloudflare/i.test(text)) {
    return { kind: 'cloudflare', evidence: snippet(text, /<title>/i) };
  }
  if (/cf[-_]chl[-_]|__cf_chl_|cf_chl_opt|id=["']challenge-(?:form|running|stage)["']|cf-browser-verification/i.test(text)) {
    return { kind: 'cloudflare', evidence: snippet(text, /cf[-_]chl|challenge-form|cf-browser-verification/i) };
  }
  if (/checking your browser before accessing/i.test(text) && /cloudflare/i.test(text)) return { kind: 'cloudflare', evidence: 'checking your browser (cloudflare)' };
  if (/(?:verify|verifying) you are human/i.test(text) && /cloudflare/i.test(text)) return { kind: 'cloudflare', evidence: snippet(text, /verify(?:ing)? you are human/i) };

  // Akamai Bot Manager
  const refresh = metaRefreshTarget(text);
  if (refresh && /[?&]bm-verify=/i.test(refresh)) return { kind: 'akamai', evidence: 'meta refresh to ?bm-verify=' };
  if (/\/_sec\/(?:verify|cp_challenge)/i.test(text)) return { kind: 'akamai', evidence: '/_sec/verify' };

  // DataDome
  if (/captcha-delivery\.com|geo\.captcha-delivery|dd=\{['"]?cid/i.test(text) || (text.length < 30000 && /datadome/i.test(text) && /captcha|blocked|robot/i.test(text))) {
    return { kind: 'datadome', evidence: snippet(text, /captcha-delivery|datadome/i) };
  }

  // PerimeterX / HUMAN
  if (/px-captcha|perimeterx|_pxhd|\/_px[a-z0-9]*\/|px-cloud\.net|human security/i.test(text) && (status === 403 || status === 429 || text.length < 30000)) {
    return { kind: 'perimeterx', evidence: snippet(text, /px-captcha|perimeterx|_px/i) };
  }

  // Imperva / Incapsula, Sucuri and similar WAF interstitials
  if (/incapsula incident id|_incapsula_resource|request unsuccessful\.\s*incapsula/i.test(text)) return { kind: 'other', evidence: 'Incapsula' };
  if (/access denied - sucuri website firewall|sucuri website firewall/i.test(text)) return { kind: 'other', evidence: 'Sucuri' };

  // Generic CAPTCHA wall: a widget plus either a blocking status or a "prove you are human" phrase.
  const widget = CAPTCHA_WIDGET.test(text);
  if (widget && (CAPTCHA_PHRASE.test(text) || status === 403 || status === 429 || status === 503) && text.length < 100000) {
    return { kind: 'captcha', evidence: snippet(text, CAPTCHA_WIDGET) };
  }
  if (!widget && CAPTCHA_PHRASE.test(text) && text.length < 20000 && (status === 403 || status === 429 || status === 503)) {
    return { kind: 'captcha', evidence: snippet(text, CAPTCHA_PHRASE) };
  }

  // A refresh into a verification URL
  if (refresh && /(?:challenge|captcha|verify|bot)/i.test(refresh)) return { kind: 'meta-refresh', evidence: refresh.slice(0, 120) };
  return null;
}

// --- HTML link extraction ------------------------------------------------------------

function parseAttrs(tag) {
  const attrs = {};
  const re = /([^\s"'<>\/=]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+)))?/g;
  const body = tag.replace(/^<\s*[a-z0-9]+/i, '').replace(/\/?>$/, '');
  let m;
  while ((m = re.exec(body)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : '';
    if (!(name in attrs)) attrs[name] = val;
  }
  return attrs;
}

function unescapeHtml(s) {
  return String(s)
    .replace(/&amp;/gi, '&')
    .replace(/&#0?38;/g, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function resolveURL(href, baseURL) {
  const h = unescapeHtml(href).trim();
  if (!h) return null;
  try {
    const u = new URL(h, baseURL || undefined);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch (_e) {
    return null;
  }
}

/**
 * @param {string} html
 * @param {string} baseURL
 * @returns {Array<{ url: string, via: 'citation_pdf_url'|'eprints'|'link-alternate'|'bepress'|'dc-identifier' }>}
 */
export function extractPdfLinksFromHtml(html, baseURL) {
  const out = [];
  const seen = new Set();
  const push = (href, via) => {
    const url = resolveURL(href, baseURL);
    if (url && !seen.has(url)) { seen.add(url); out.push({ url, via }); }
  };
  const src = String(html || '');
  const metas = src.match(/<meta\b[^>]*>/gi) || [];
  const found = { citation_pdf_url: [], bepress: [], eprints: [], 'dc-identifier': [] };
  for (const tag of metas) {
    const a = parseAttrs(tag);
    const name = String(a.name || a.property || '').toLowerCase();
    const content = a.content;
    if (!content) continue;
    if (name === 'citation_pdf_url') found.citation_pdf_url.push(content);
    else if (name === 'bepress_citation_pdf_url') found.bepress.push(content);
    else if (name === 'eprints.document_url') found.eprints.push(content);
    else if ((name === 'dc.identifier' || name === 'dc.relation') && /\.pdf(?:[?#]|$)/i.test(content) && /^https?:|^\//i.test(content)) found['dc-identifier'].push(content);
  }
  for (const v of found.citation_pdf_url) push(v, 'citation_pdf_url');
  for (const v of found.bepress) push(v, 'bepress');
  for (const v of found.eprints) push(v, 'eprints');
  const links = src.match(/<link\b[^>]*>/gi) || [];
  for (const tag of links) {
    const a = parseAttrs(tag);
    if (/\balternate\b/i.test(a.rel || '') && /application\/pdf/i.test(a.type || '') && a.href) push(a.href, 'link-alternate');
  }
  for (const v of found['dc-identifier']) push(v, 'dc-identifier');
  return out;
}

/**
 * @param {string} html
 * @param {string} baseURL
 * @returns {string|null} target of <meta http-equiv="refresh" content="N;url=...">
 */
export function extractMetaRefresh(html, baseURL) {
  const tags = String(html || '').match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const a = parseAttrs(tag);
    if (String(a['http-equiv'] || '').toLowerCase() !== 'refresh' || !a.content) continue;
    const m = /^\s*\d*(?:\.\d+)?\s*[;,]?\s*(?:url\s*=\s*)?(?:"([^"]+)"|'([^']+)'|(.+?))\s*$/i.exec(unescapeHtml(a.content));
    const target = m && (m[1] || m[2] || m[3]);
    if (target && !/^\d+(?:\.\d+)?$/.test(target.trim())) {
      const url = resolveURL(target, baseURL);
      if (url) return url;
    }
  }
  return null;
}
