// Manual-download helper (DESIGN D5): everything that needs no Zotero object, injected for Node tests.
//
// For items the pipeline could not fetch (bot check, HTTP 401/402/403) the user downloads the PDF in the default
// browser. This module keeps the persistent queue of such items, watches the download folder for new PDFs, decides
// which waiting item a new file belongs to (reusing src/folder/folderMatch.mjs, candidates limited to the waiting
// items), and validates files dropped onto a row. It never opens a page itself (openURL is handed to the user's
// browser), never reads browser data, and never moves, renames or deletes a file in the download folder.
//
// Lives in its own module because it is larger than the other runners and, unlike them, is exercised by unit tests
// through injected IOUtils/PathUtils/matcher; the Zotero-bound glue is in manualRunner.mjs.

import { ATTEMPT_OUTCOME, ERROR_CODE, ITEM_STATUS, MESSAGE_ID, PREF_DEFAULTS } from '../core/types.mjs';
import { sanitizeStoredURL, doiLinkOf } from '../core/ids.mjs';
import { readOnlyMessage, WRITE_STATE } from './libraryState.mjs';

// ---- preferences (defaults live in src/core/types.mjs PREF_DEFAULTS; this is the manual.* view of them) -------

export const MANUAL_PREF_DEFAULTS = Object.freeze(Object.fromEntries(
  Object.entries(PREF_DEFAULTS).filter(([k]) => k.startsWith('manual.'))));

export function normalizeManualPrefs(raw = {}) {
  const num = (v, d, lo, hi) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  return {
    downloadDir: typeof raw['manual.downloadDir'] === 'string' ? raw['manual.downloadDir'].trim() : '',
    claimMode: raw['manual.claimMode'] === 'ask' ? 'ask' : 'auto',
    pollIntervalMs: num(raw['manual.pollIntervalMs'], 2000, 500, 60000),
    openBatchSize: num(raw['manual.openBatchSize'], 5, 1, 20),
    scanDays: num(raw['manual.scanDays'], 14, 1, 365),
  };
}

// ---- queue entries -------------------------------------------------------------------------------------------

export const ENTRY_STATUS = Object.freeze({
  WAITING: 'waiting',
  ATTACHED: 'attached',
  PENDING: 'pending',     // a downloaded file probably belongs here; waits for the user's confirmation
  SKIPPED: 'skipped',
  READ_ONLY: 'read-only', // the item's library does not allow attaching files: never matched, never retried
});
export const MAX_QUEUE = 500;
const STATUS_VALUES = new Set(Object.values(ENTRY_STATUS));
const BLOCKING_HTTP = new Set([401, 402, 403]);

export const queueKey = (e) => `${e.libraryID}/${e.itemKey}`;

/** Results worth a manual download: bot check, or a landing page that answered 401/402/403 (paywall / forbidden). */
export function shouldQueue(result) {
  if (!result) return false;
  if ([ITEM_STATUS.SUCCESS, ITEM_STATUS.SKIPPED, ITEM_STATUS.CANCELLED].includes(result.status)) return false;
  if (result.status === ITEM_STATUS.NEEDS_MANUAL) return true;
  return (result.attempts || []).some((a) =>
    a.outcome === ATTEMPT_OUTCOME.CHALLENGE || (a.outcome === ATTEMPT_OUTCOME.HTTP_ERROR && BLOCKING_HTTP.has(a.httpStatus)));
}

/**
 * Landing page the user's browser opens: the pipeline's manual links first, then doi.org. This is the original link
 * (it may carry a signature); it only lives in memory for the current session (entry.sessionURL).
 */
export function landingFor(result, doi) {
  const link = (result.manualLinks || []).find((u) => /^https?:\/\//i.test(u));
  return link || doiLinkOf(doi);
}

/** Landing page that is stored in the preferences and shown to the user: the DOI link when there is a DOI, else the sanitized link. */
export function storedLandingFor(result, doi) {
  return doiLinkOf(doi) || sanitizeStoredURL(landingFor(result, doi));
}

/**
 * @param {object} e raw entry (stored JSON or a new one)
 * @param {number} [now]
 * @param {boolean} [keepSession] keep `sessionURL` (the original link) in memory; stored JSON never provides it
 */
export function normalizeEntry(e, now = 0, keepSession = false) {
  if (!e || typeof e.itemKey !== 'string' || !e.itemKey || !Number.isInteger(e.libraryID)) return null;
  // what is stored never keeps credential-like parameters, a fragment or user info (also for entries of older versions)
  const url = typeof e.url === 'string' ? sanitizeStoredURL(e.url).slice(0, 500) : '';
  const out = {
    libraryID: e.libraryID,
    itemKey: e.itemKey,
    title: String(e.title || '').slice(0, 300),
    url,
    status: STATUS_VALUES.has(e.status) ? e.status : ENTRY_STATUS.WAITING,
    addedAt: Number.isFinite(e.addedAt) ? e.addedAt : now,
  };
  if (keepSession && typeof e.sessionURL === 'string' && /^https?:\/\//i.test(e.sessionURL)) out.sessionURL = e.sessionURL;
  return out;
}

/** True when the stored queue JSON holds a URL that sanitizing would change (a leftover of an older version). */
export function hasUnsafeStoredURL(json) {
  let list;
  try { list = JSON.parse(json); } catch (e) { return false; }
  return Array.isArray(list) && list.some((x) => x && typeof x.url === 'string' && x.url !== '' && sanitizeStoredURL(x.url) !== x.url);
}

/** Stored JSON -> entries. Previous-session leftovers: "attached" is finished, "pending" asks again as waiting. */
export function parseQueue(json, now = 0) {
  let list;
  try { list = JSON.parse(json); } catch (e) { return []; }
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const e = normalizeEntry(raw, now);
    if (!e || seen.has(queueKey(e))) continue;
    seen.add(queueKey(e));
    if (e.status === ENTRY_STATUS.ATTACHED) continue;
    if (e.status === ENTRY_STATUS.PENDING) e.status = ENTRY_STATUS.WAITING;
    out.push(e);
  }
  return out;
}

/** At most `max` entries; when over the limit the oldest finished/skipped ones go first, waiting ones last. */
export function trimQueue(entries, max = MAX_QUEUE) {
  if (entries.length <= max) return entries.slice();
  const rank = (e) => (e.status === ENTRY_STATUS.ATTACHED ? 0 : e.status === ENTRY_STATUS.SKIPPED || e.status === ENTRY_STATUS.READ_ONLY ? 1 : 2);
  const drop = new Set(
    entries.map((e, i) => ({ i, r: rank(e), t: e.addedAt }))
      .sort((a, b) => a.r - b.r || a.t - b.t || a.i - b.i)
      .slice(0, entries.length - max).map((x) => x.i));
  return entries.filter((_, i) => !drop.has(i));
}

/** Entries -> JSON (without finished ones; pending is stored as waiting), limited to `max` entries. */
export function serializeQueue(entries, max = MAX_QUEUE) {
  return JSON.stringify(trimQueue(entries, max).filter((e) => e.status !== ENTRY_STATUS.ATTACHED).map((e) => ({
    // only the sanitized link is stored; entry.sessionURL (the original) never leaves memory
    libraryID: e.libraryID, itemKey: e.itemKey, title: e.title, url: sanitizeStoredURL(e.url),
    status: e.status === ENTRY_STATUS.PENDING ? ENTRY_STATUS.WAITING : e.status, addedAt: e.addedAt,
  })));
}

/**
 * @param {{ loadJSON: () => string, saveJSON: (json: string) => void, max?: number, now?: () => number }} deps
 */
export function createManualQueue({ loadJSON, saveJSON, max = MAX_QUEUE, now = () => Date.now() }) {
  const stored = loadJSON();
  // links stored by older versions may still carry signatures: they are cleaned on read and written back at once
  let entries = parseQueue(stored, now());
  const persist = () => {
    entries = trimQueue(entries, max);
    saveJSON(serializeQueue(entries, max));
  };
  if (hasUnsafeStoredURL(stored)) persist();
  const find = (key) => entries.find((e) => queueKey(e) === key);
  return {
    entries: () => entries,
    get: find,
    waiting: () => entries.filter((e) => e.status === ENTRY_STATUS.WAITING),
    active: () => entries.filter((e) => e.status === ENTRY_STATUS.WAITING || e.status === ENTRY_STATUS.PENDING),
    /** Add or refresh an entry; a finished or skipped item that fails again becomes waiting again. */
    upsert(raw) {
      // `raw.url` is cleaned by normalizeEntry; `raw.sessionURL` (the original link) is only kept in memory
      const e = normalizeEntry({ ...raw, status: ENTRY_STATUS.WAITING }, now(), true);
      if (!e) return null;
      const old = find(queueKey(e));
      if (old) {
        Object.assign(old, { title: e.title || old.title, url: e.url || old.url, status: ENTRY_STATUS.WAITING });
        if (e.url) {
          if (e.sessionURL) old.sessionURL = e.sessionURL;
          else delete old.sessionURL;
        }
        persist();
        return old;
      }
      entries.push(e);
      persist();
      return e;
    },
    setStatus(key, status) {
      const e = find(key);
      if (!e || !STATUS_VALUES.has(status)) return false;
      e.status = status;
      persist();
      return true;
    },
    remove(key) {
      const n = entries.length;
      entries = entries.filter((e) => queueKey(e) !== key);
      if (entries.length !== n) persist();
      return entries.length !== n;
    },
    /**
     * Drop entries whose item is gone, or that already have a PDF (unless this session attached it).
     * @param {(e: object) => ('missing'|'has-pdf'|null)} check
     * @returns {string[]} removed keys
     */
    prune(check) {
      const removed = [];
      entries = entries.filter((e) => {
        if (e.status === ENTRY_STATUS.ATTACHED) return true;
        if (!check(e)) return true;
        removed.push(queueKey(e));
        return false;
      });
      if (removed.length) persist();
      return removed;
    },
    persist,
  };
}

// ---- download-folder watcher -----------------------------------------------------------------------------------

const IGNORED_SUFFIXES = ['.crdownload', '.download', '.part', '.partial', '.tmp', '.opdownload'];

/** A finished PDF by name: not hidden, ends with .pdf, and not one of the browsers' partial-download names. */
export function isCandidateName(name) {
  if (!name || name.startsWith('.')) return false;
  const lower = name.toLowerCase();
  if (IGNORED_SUFFIXES.some((s) => lower.endsWith(s))) return false;
  return lower.endsWith('.pdf');
}

export const DAY_MS = 24 * 3600 * 1000;
/** Files queued items may have been downloaded for: a little before the item entered the queue. */
export const BASELINE_SLACK_MS = 10 * 60 * 1000;
/** A file whose last write is older than this is not being downloaded any more. */
export const SETTLE_MS = 5000;

/** Why a folder could not be read: 'permission' (e.g. macOS privacy), 'missing' or 'other'. */
export function classifyReadError(e) {
  const name = e && e.name;
  const msg = String(e && e.message || e || '');
  if (name === 'NotAllowedError' || /EACCES|EPERM|not permitted|permission denied/i.test(msg)) return 'permission';
  if (name === 'NotFoundError' || /ENOENT|no such file|does not exist|not found/i.test(msg)) return 'missing';
  return 'other';
}

/**
 * Detects the PDFs a user downloaded for waiting items. Read-only: only getChildren and stat are used.
 *
 * A file is a candidate when it is not in the snapshot taken at start(), or its modification time moved on since
 * then, or -- the case of "downloaded first, opened the window later" -- its mtime is not older than `since`
 * (the caller passes the enqueue time of the oldest waiting item minus a margin). It counts as finished when its
 * size did not change between two polls, or when it was already there at start() and its last write is older
 * than SETTLE_MS. Processed files are remembered by path and mtime.
 * @param {{ IOUtils: any, PathUtils: any, now?: () => number }} deps
 */
export function createDownloadWatcher({ IOUtils, PathUtils, now = () => Date.now() }) {
  let dir = null;
  let snapshot = new Map();       // path -> mtime at start
  let seen = new Map();           // path -> { size, mtime } from the previous poll
  const processed = new Set();    // `${path}|${mtime}`
  const status = { error: null, lastPollAt: null, seen: 0, candidates: 0 };

  /** @returns {Promise<{ files: Array<{path, size, mtime}>, error: null | {code: string, message: string} }>} */
  async function listPdfs(directory) {
    const files = [];
    let children;
    try {
      children = await IOUtils.getChildren(directory);
    } catch (e) {
      return { files, error: { code: classifyReadError(e), message: String(e && e.message || e) } };
    }
    for (const path of children) {
      if (!isCandidateName(PathUtils.filename(path))) continue;
      try {
        const st = await IOUtils.stat(path);
        if (st.type === 'directory') continue;
        files.push({ path, size: st.size, mtime: st.lastModified });
      } catch (e) { /* vanished while scanning */ }
    }
    return { files, error: null };
  }

  return {
    get dir() { return dir; },
    get active() { return dir !== null; },
    status: () => ({ ...status }),
    listPdfs,
    async start(directory) {
      dir = directory;
      const r = await listPdfs(directory);
      snapshot = new Map(r.files.map((f) => [f.path, f.mtime]));
      seen = new Map();
      Object.assign(status, { error: r.error, lastPollAt: null, seen: r.files.length, candidates: 0 });
    },
    stop() {
      dir = null;
      snapshot = new Map();
      seen = new Map();
    },
    markProcessed(path, mtime) { processed.add(`${path}|${mtime}`); },
    isProcessed(path, mtime) { return processed.has(`${path}|${mtime}`); },
    /**
     * @param {{ since?: number|null }} [opts] mtime from which files already present at start() are candidates
     * @returns {Promise<Array<{path: string, size: number, mtime: number}>>} candidate, finished, unprocessed files
     */
    async poll({ since = null } = {}) {
      if (dir === null) return [];
      const ready = [];
      const next = new Map();
      const r = await listPdfs(dir);
      const t = now();
      let candidates = 0;
      for (const f of r.files) {
        if (processed.has(`${f.path}|${f.mtime}`)) continue;
        const old = snapshot.get(f.path);
        const isNew = old === undefined || f.mtime > old || (since !== null && f.mtime >= since);
        if (!isNew) continue;
        candidates++;
        const prev = seen.get(f.path);
        const stable = prev && prev.size === f.size && prev.mtime === f.mtime && f.size > 0;
        const settled = old !== undefined && f.size > 0 && t - f.mtime >= SETTLE_MS;
        if (stable || settled) ready.push(f);
        next.set(f.path, { size: f.size, mtime: f.mtime });
      }
      seen = next;
      Object.assign(status, { error: r.error, lastPollAt: t, seen: r.files.length, candidates });
      return ready;
    },
  };
}

// ---- reading and matching a downloaded PDF -----------------------------------------------------------------------

const MIN_TEXT_CHARS = 50;

/**
 * Open a PDF far enough to match it: first two pages of text (DOI / arXiv id / title) and the first-page layout
 * (title candidates). Returns a LocalPdfInfo, or why the file cannot be matched.
 * @returns {Promise<{ kind: 'ok', info: object } | { kind: 'not-pdf' } | { kind: 'scanned' } | { kind: 'error', message: string }>}
 */
export async function analysePdf({ bytes, path, fileName, size, pdf, extractTitleCandidates }) {
  const head = bytes.subarray ? bytes.subarray(0, 1024) : bytes;
  let sawMagic = false;
  for (let i = 0; i + 4 < head.length; i++) {
    if (head[i] === 0x25 && head[i + 1] === 0x50 && head[i + 2] === 0x44 && head[i + 3] === 0x46 && head[i + 4] === 0x2d) { sawMagic = true; break; }
  }
  if (!sawMagic) return { kind: 'not-pdf' };
  let first;
  try {
    first = await pdf.extractText(bytes, { maxPages: 2 });
  } catch (e) {
    if (e && e.code === 'not-pdf') return { kind: 'not-pdf' };
    return { kind: 'error', message: String(e && e.message || e) };
  }
  const chars = first.pages.join('').replace(/\s+/g, '').length;
  if (chars < MIN_TEXT_CHARS) return { kind: 'scanned' };
  let recognizer = null;
  if (typeof pdf.getRecognizerData === 'function') {
    try { recognizer = await pdf.getRecognizerData(bytes); } catch (e) { recognizer = null; }
  }
  return {
    kind: 'ok',
    info: {
      path, fileName, size, totalPages: first.totalPages, pages: first.pages,
      fullTextExtracted: first.pages.length >= first.totalPages,
      pdfMetadata: (recognizer && recognizer.metadata) || {},
      titleCandidates: recognizer && extractTitleCandidates ? extractTitleCandidates(recognizer) : [],
    },
  };
}

/**
 * Which waiting item does the file belong to? Candidates are only the snapshots passed in (the waiting items).
 * @returns {{ action: 'attach'|'ask'|'none', itemKey?: string, score: number, candidates: Array<{itemKey: string, score: number}>, method?: string|null }}
 */
/** Minimum first-page title score that must back up an identifier match before a file is attached unattended. */
export const AUTO_ID_MIN_TITLE = 0.6;

export function decideClaim({ info, snapshots, matchFolder, deps, mode = 'auto', accept = 0.85 }) {
  const [m] = matchFolder([info], snapshots, { deps, accept });
  if (!m) return { action: 'none', score: 0, candidates: [] };
  const alt = (m.alternatives || []).map((a) => ({ itemKey: a.itemKey, score: a.score }));
  if (m.status === 'matched' && m.itemKey) {
    const candidates = [{ itemKey: m.itemKey, score: m.score }, ...alt];
    let action = mode === 'ask' ? 'ask' : 'attach';
    // A DOI / arXiv id on the first pages is decisive for folder matching (the user reviews the table there), but a
    // different paper can cite the waiting item's DOI in a footnote. Without review, also require the title.
    if (action === 'attach' && (m.method === 'doi-in-text' || m.method === 'arxiv-in-text')) {
      const snap = snapshots.find((x) => x.key === m.itemKey);
      const firstText = (info.pages || []).slice(0, 2).join('\n');
      let titleScore = 0;
      try { titleScore = snap && deps && deps.text ? deps.text.matchTitleInText(snap.title || '', firstText).score : 0; } catch (e) { titleScore = 0; }
      if (titleScore < AUTO_ID_MIN_TITLE) action = 'ask';
    }
    return { action, itemKey: m.itemKey, score: m.score, method: m.method, candidates };
  }
  if (m.status === 'ambiguous' || m.status === 'item-has-pdf') {
    const candidates = alt.length ? alt : (m.itemKey ? [{ itemKey: m.itemKey, score: m.score }] : []);
    return candidates.length ? { action: 'ask', score: m.score, method: m.method, candidates } : { action: 'none', score: m.score, candidates: [] };
  }
  if (m.status === 'unmatched' && alt.length) return { action: 'ask', score: m.score, method: m.method, candidates: alt };
  return { action: 'none', score: m.score || 0, candidates: [] };
}

/**
 * Validation of a file the user dropped on (or assigned to) one item: does its first page match that item?
 * @returns {{ ok: boolean, score: number, method: string|null }}
 */
export function validateForItem({ info, snapshot, matchFolder, deps, accept = 0.85 }) {
  const [m] = matchFolder([info], [snapshot], { deps, accept });
  const ok = !!m && (m.status === 'matched' || m.status === 'item-has-pdf') && m.itemKey === snapshot.key;
  return { ok, score: m ? m.score : 0, method: m ? m.method : null };
}

// ---- controller ----------------------------------------------------------------------------------------------------

const unclaimedMessage = (kind, extra = {}) => {
  switch (kind) {
    case 'not-pdf': return { messageId: MESSAGE_ID.NOT_PDF, messageArgs: { contentType: 'unknown' }, message: 'not a PDF' };
    case 'scanned': return { messageId: MESSAGE_ID.SCANNED_NO_TEXT, message: 'no extractable text (scan?)' };
    case 'too-large': return { messageId: 'fulltext-plus-manual-too-large', message: 'file too large' };
    case 'error': return {
      messageId: extra.messageId || '', messageArgs: extra.messageArgs, message: extra.message || 'could not read the file',
    };
    default: return { messageId: 'fulltext-plus-manual-no-match', message: 'no waiting item matches this file' };
  }
};

const PATH_START = String.raw`(?:(?<![A-Za-z0-9])[A-Za-z]:[\\/]|\\\\|(?<![\w.~:/\\-])/(?:Users|home|root|Volumes|mnt|var|private|tmp|opt)/)`;
const PATH_QUOTED = new RegExp('(["\'`])' + PATH_START + String.raw`[^\r\n]*?\1`, 'g');
const PATH_WITH_SPACES = new RegExp(PATH_START + String.raw`[^"'\r\n]*?\.pdf\b`, 'gi');
const PATH_PLAIN = new RegExp(PATH_START + String.raw`[^\s"'` + '`' + String.raw`<>]*`, 'g');
// any other absolute path with at least two segments (not part of a URL, a "~/" path or an item key like "1/ABCD")
const PATH_GENERIC = /(?<![\w.~:/\\-])\/[^\s"'`<>/]+\/[^\s"'`<>]*/g;

/** Debug-output safety net: absolute file paths (up to the next whitespace or quote) become "<path>". */
export function scrubPaths(msg) {
  return String(msg).replace(PATH_QUOTED, '$1<path>$1').replace(PATH_WITH_SPACES, '<path>').replace(PATH_PLAIN, '<path>').replace(PATH_GENERIC, '<path>');
}

/**
 * The object the find-full-text window talks to (io.manual). All Zotero access is injected.
 * @param {object} deps
 *   queue, getPrefs() -> normalized prefs, homeDir() -> string, IOUtils, PathUtils, pdf, extractTitleCandidates,
 *   matchFolder, text, ids, snapshotFor(entry) -> ItemSnapshot|null, resolveItem(entry) -> 'missing'|'has-pdf'|null,
 *   attach(entry, path) -> Promise<number>, openURL(url), log(msg), debug(msg) (always-on diagnostics), redactURL(s),
 *   maxBytes, now() -> ms
 */
export function createManualController(deps) {
  const { queue, IOUtils, PathUtils } = deps;
  const now = deps.now || (() => Date.now());
  const watcher = createDownloadWatcher({ IOUtils, PathUtils, now });
  const log = deps.log || (() => {});
  // diagnostics for the Debug Output: always on, prefixed by the caller
  const debug = deps.debug || log;
  // maxBytes may be a number or a getter (so a changed maxPdfMB preference applies without a restart)
  const maxBytes = () => {
    const v = typeof deps.maxBytes === 'function' ? deps.maxBytes() : deps.maxBytes;
    return Number.isFinite(v) && v > 0 ? v : 150 * 1024 * 1024;
  };
  const listeners = new Set();
  const opened = new Set();
  const pending = new Map();      // queue key -> { path, fileName, mtime, candidates: [{key, score}] }
  const attachedIDs = new Map();
  let unclaimed = [];             // { path, fileName, mtime, messageId, messageArgs, message }
  let busy = false;
  let scanning = false;
  let lastScan = null;            // { at, n, attached, pending, unclaimed } or { at, error }
  let scanError = null;
  let lastPollLog = '';

  const prefs = () => deps.getPrefs();
  // '' = the Downloads folder of the home directory; a leading ~ is expanded
  const downloadDir = () => {
    const p = prefs().downloadDir;
    if (!p) return PathUtils.join(deps.homeDir(), 'Downloads');
    if (p === '~') return deps.homeDir();
    if (p.startsWith('~/')) return PathUtils.join(deps.homeDir(), p.slice(2));
    return p;
  };
  const shortDir = (d) => {
    const home = deps.homeDir();
    return d === home ? '~' : d.startsWith(home + '/') ? '~' + d.slice(home.length) : d;
  };
  // Debug output (Zotero's Debug Output can be submitted with bug reports) never carries file names or absolute
  // paths: files get a temporary number within the current scan, the folder is only logged in its "~/..." form.
  // A custom folder name can reveal personal information, so only the default folder is named.
  const debugDir = (d) => (d === PathUtils.join(deps.homeDir(), 'Downloads') ? '~/Downloads' : '<custom dir>');
  const fileNumbers = new Map();
  const resetFileNumbers = () => fileNumbers.clear();
  const fileLabel = (p) => {
    let n = fileNumbers.get(p);
    if (!n) { n = fileNumbers.size + 1; fileNumbers.set(p, n); }
    return 'file#' + n;
  };
  const errorCode = (e) => {
    const c = e && (e.code || e.name);
    const s = typeof c === 'string' || typeof c === 'number' ? String(c).replace(/[^A-Za-z0-9_.-]/g, '') : '';
    return s || 'error';
  };
  /** Files already present are candidates when they are not older than the oldest waiting item (minus a margin),
   *  but never older than the scan window, so a long-forgotten queue does not make the whole folder a candidate. */
  const baseline = () => {
    const waiting = queue.waiting();
    if (!waiting.length) return null;
    const oldest = Math.min(...waiting.map((e) => e.addedAt || 0));
    return Math.max(oldest - BASELINE_SLACK_MS, now() - (prefs().scanDays || 14) * DAY_MS);
  };

  function state() {
    const p = prefs();
    const entries = queue.entries().map((e) => {
      const key = queueKey(e);
      const pend = pending.get(key);
      return {
        key, libraryID: e.libraryID, itemKey: e.itemKey, title: e.title, url: e.url, status: e.status,
        opened: opened.has(key), attachmentID: attachedIDs.get(key) || null,
        pending: pend ? {
          path: pend.path, fileName: pend.fileName,
          candidates: pend.candidates.map((c) => ({ key: c.key, label: (queue.get(c.key) || {}).title || c.key, score: c.score })),
        } : null,
      };
    });
    return {
      entries,
      unclaimed: unclaimed.map(({ sig, ...u }) => u),
      waiting: queue.waiting().length,
      pendingCount: queue.entries().filter((e) => e.status === ENTRY_STATUS.PENDING).length,
      watching: watcher.active,
      downloadDir: watcher.active ? watcher.dir : downloadDir(),
      watch: (() => {
        const st = watcher.status();
        const dir = watcher.active ? watcher.dir : downloadDir();
        return {
          active: watcher.active, dir, dirShort: shortDir(dir), error: st.error || scanError,
          lastPollAt: st.lastPollAt, seen: st.seen, candidates: st.candidates,
        };
      })(),
      scanning,
      lastScan,
      scanDays: p.scanDays,
      claimMode: p.claimMode,
      pollIntervalMs: p.pollIntervalMs,
      openBatchSize: p.openBatchSize,
    };
  }
  const emit = () => {
    const s = state();
    for (const fn of [...listeners]) {
      try { fn(s); } catch (e) { /* closed window */ }
    }
  };

  // deps.writeState(entry) -> 'ok'|'read-only'|'files-read-only' (optional; absent = every library accepts files)
  const writeStateOf = (entry) => (typeof deps.writeState === 'function' ? deps.writeState(entry) : WRITE_STATE.OK);

  /** The entry's library does not accept files: it leaves the waiting set (no matching, no retries) until that changes. */
  function markReadOnly(key) {
    const p = pending.get(key);
    queue.setStatus(key, ENTRY_STATUS.READ_ONLY);
    pending.delete(key);
    // a file that was waiting for confirmation on this row is offered again under the unclaimed files
    if (p) addUnclaimed(p.path, p.mtime, 'none');
  }

  /** Waiting entries of read-only libraries become 'read-only'; 'read-only' ones whose library is writable again wait again. */
  function syncWriteStates() {
    if (typeof deps.writeState !== 'function') return;
    for (const e of [...queue.entries()]) {
      const key = queueKey(e);
      const state = writeStateOf(e);
      if (state !== WRITE_STATE.OK && (e.status === ENTRY_STATUS.WAITING || e.status === ENTRY_STATUS.PENDING)) markReadOnly(key);
      else if (state === WRITE_STATE.OK && e.status === ENTRY_STATUS.READ_ONLY) queue.setStatus(key, ENTRY_STATUS.WAITING);
    }
  }

  function refresh() {
    const removed = queue.prune((e) => deps.resolveItem(e));
    for (const key of removed) { pending.delete(key); opened.delete(key); }
    syncWriteStates();
    if (!queue.active().length) stopWatching();
    emit();
    return removed;
  }

  function stopWatching() {
    if (watcher.active) debug('watcher stopped (' + debugDir(watcher.dir) + ')');
    watcher.stop();
  }

  function snapshotsFor(entries) {
    const out = [];
    for (const e of entries) {
      const snap = deps.snapshotFor(e);
      if (snap) out.push({ ...snap, key: queueKey(e), _attachments: [] });
    }
    return out;
  }

  async function finishAttach(entry, path, mtime) {
    const key = queueKey(entry);
    try {
      const id = await deps.attach(entry, path);
      attachedIDs.set(key, id);
      queue.setStatus(key, ENTRY_STATUS.ATTACHED);
      pending.delete(key);
      if (mtime !== undefined) watcher.markProcessed(path, mtime);
      debug(fileLabel(path) + ' attached to ' + key);
      return { ok: true, attachmentID: id };
    } catch (e) {
      if (e && e.skipped) {
        // the item received a PDF in the meantime: nothing left to do for it
        queue.remove(key);
        pending.delete(key);
        return { ok: false, removed: true, message: String(e.message) };
      }
      if (e && e.code === ERROR_CODE.READ_ONLY_LIBRARY) {
        // the library does not accept files (any more): the row says so and is not retried; the file stays where it is
        debug(fileLabel(path) + ' not attached to ' + key + ' (' + e.state + ')');
        if (queue.get(key)) queue.setStatus(key, ENTRY_STATUS.READ_ONLY);
        pending.delete(key);
        if (mtime !== undefined) watcher.markProcessed(path, mtime);
        return { ok: false, readOnly: true, ...readOnlyMessage(e.state) };
      }
      return { ok: false, message: String(e && e.message || e) };
    }
  }

  const waitingSignature = () => queue.waiting().map(queueKey).sort().join(',');

  function addUnclaimed(path, mtime, kind, extra) {
    unclaimed = unclaimed.filter((u) => u.path !== path);
    // `sig`: which items were waiting when the file found no match; the scan looks at the file again when that changed
    unclaimed.push({ path, fileName: PathUtils.filename(path), mtime, ...unclaimedMessage(kind, extra), sig: waitingSignature() });
  }

  async function readAndAnalyse(path, size) {
    if (size > maxBytes()) return { kind: 'too-large' };
    const bytes = await IOUtils.read(path);
    return analysePdf({ bytes, path, fileName: PathUtils.filename(path), size, pdf: deps.pdf, extractTitleCandidates: deps.extractTitleCandidates });
  }

  /** @returns {Promise<'attached'|'pending'|'unclaimed'>} */
  async function processFile(f) {
    const analysis = await readAndAnalyse(f.path, f.size);
    if (analysis.kind !== 'ok') {
      addUnclaimed(f.path, f.mtime, analysis.kind, analysis);
      watcher.markProcessed(f.path, f.mtime);
      debug(fileLabel(f.path) + ' -> unclaimed (' + analysis.kind + ')');
      return 'unclaimed';
    }
    const waiting = queue.waiting();
    const snapshots = snapshotsFor(waiting);
    const decision = decideClaim({
      info: analysis.info, snapshots, matchFolder: deps.matchFolder, deps: { text: deps.text, ids: deps.ids }, mode: prefs().claimMode,
    });
    if (decision.action === 'attach') {
      const entry = queue.get(decision.itemKey);
      const res = await finishAttach(entry, f.path, f.mtime);
      if (res.ok) {
        unclaimed = unclaimed.filter((u) => u.path !== f.path);
        debug(fileLabel(f.path) + ' -> attached to ' + decision.itemKey + ' (score ' + decision.score.toFixed(2) + ')');
        return 'attached';
      }
      addUnclaimed(f.path, f.mtime, 'error', { message: res.message, messageId: res.messageId, messageArgs: res.messageArgs });
      watcher.markProcessed(f.path, f.mtime);
      debug(fileLabel(f.path) + ' -> unclaimed (attach failed' + (res.readOnly ? ': read-only library' : '') + ')');
      return 'unclaimed';
    }
    if (decision.action === 'ask') {
      const host = queue.get(decision.candidates[0].itemKey);
      if (host && !pending.has(queueKey(host))) {
        pending.set(queueKey(host), {
          path: f.path, fileName: PathUtils.filename(f.path), mtime: f.mtime,
          candidates: decision.candidates.map((c) => ({ key: c.itemKey, score: c.score })),
        });
        queue.setStatus(queueKey(host), ENTRY_STATUS.PENDING);
        unclaimed = unclaimed.filter((u) => u.path !== f.path);
        watcher.markProcessed(f.path, f.mtime);
        debug(fileLabel(f.path) + ' -> to confirm for ' + queueKey(host) + ' (' + decision.candidates.length + ' candidate(s))');
        return 'pending';
      }
    }
    addUnclaimed(f.path, f.mtime, 'none');
    watcher.markProcessed(f.path, f.mtime);
    debug(fileLabel(f.path) + ' -> unclaimed (no waiting item matches; best score ' + (decision.score || 0).toFixed(2) + ')');
    return 'unclaimed';
  }

  async function attachFile(entryKey, path, { force = false } = {}) {
    const entry = queue.get(entryKey);
    if (!entry) return { ok: false, message: 'unknown queue entry' };
    // a dropped or assigned file for an item whose library does not accept files: say so before reading anything
    const state = writeStateOf(entry);
    if (state !== WRITE_STATE.OK) {
      if (entry.status !== ENTRY_STATUS.READ_ONLY) markReadOnly(entryKey);
      emit();
      return { ok: false, readOnly: true, ...readOnlyMessage(state) };
    }
    if (entry.status === ENTRY_STATUS.READ_ONLY) queue.setStatus(entryKey, ENTRY_STATUS.WAITING); // writable again
    let st;
    try { st = await IOUtils.stat(path); } catch (e) { return { ok: false, message: 'file not found' }; }
    if (!/\.pdf$/i.test(path)) return { ok: false, notPdf: true, message: 'not a PDF file name' };
    const analysis = await readAndAnalyse(path, st.size);
    if (analysis.kind === 'not-pdf') return { ok: false, notPdf: true, message: 'not a PDF' };
    if (analysis.kind === 'too-large') return { ok: false, message: 'file too large' };
    if (analysis.kind === 'error') return { ok: false, message: analysis.message };
    let check = { ok: false, score: 0, method: null };
    if (analysis.kind === 'ok') {
      const snaps = snapshotsFor([entry]);
      if (snaps.length) {
        check = validateForItem({ info: analysis.info, snapshot: snaps[0], matchFolder: deps.matchFolder, deps: { text: deps.text, ids: deps.ids } });
      }
    }
    // scanned files cannot be verified: always ask, like a title mismatch
    if (!check.ok && !force) return { ok: false, needsConfirm: true, score: check.score, unverifiable: analysis.kind === 'scanned' };
    const res = await finishAttach(entry, path, st.lastModified);
    if (res.ok) {
      unclaimed = unclaimed.filter((u) => u.path !== path);
      if (!queue.active().length) stopWatching();
    }
    emit();
    return res;
  }

  return {
    subscribe(fn) { listeners.add(fn); fn(state()); return () => listeners.delete(fn); },
    getState: state,
    refresh,

    /** Called by the find-full-text runner for every finished item. */
    addResult(result, snap) {
      if (!shouldQueue(result) || !snap) return false;
      // a library that does not accept files has nothing to wait for
      if (writeStateOf({ libraryID: snap.libraryID, itemKey: snap.key }) !== WRITE_STATE.OK) return false;
      const doi = (deps.ids && typeof deps.ids.extractIdentifiers === 'function' && deps.ids.extractIdentifiers(snap).doi) || null;
      const e = queue.upsert({
        libraryID: snap.libraryID, itemKey: snap.key, title: snap.title || '',
        // stored and shown: DOI link or sanitized link; the original link stays in memory for opening the page
        url: storedLandingFor(result, doi),
        sessionURL: landingFor(result, doi),
      });
      if (e) emit();
      return !!e;
    },
    /** The item got its PDF some other way (a later search, a retry). */
    markDone(libraryID, itemKey) {
      if (queue.remove(`${libraryID}/${itemKey}`)) emit();
    },

    openLanding(key) {
      const e = queue.get(key);
      if (!e || !e.url) return false;
      deps.openURL(e.sessionURL || e.url);
      opened.add(key);
      log('opened landing page ' + (deps.redactURL ? deps.redactURL(e.url) : ''));
      emit();
      return true;
    },
    /** Open the landing pages of the next n waiting items that have not been opened yet. */
    openNext(n) {
      const count = n || prefs().openBatchSize;
      let done = 0;
      for (const e of queue.waiting()) {
        if (done >= count) break;
        const key = queueKey(e);
        if (opened.has(key) || !e.url) continue;
        deps.openURL(e.sessionURL || e.url);
        opened.add(key);
        done++;
      }
      emit();
      return done;
    },
    setStatus(key, status) {
      if (![ENTRY_STATUS.WAITING, ENTRY_STATUS.SKIPPED].includes(status)) return false;
      const ok = queue.setStatus(key, status);
      if (ok) pending.delete(key);
      if (!queue.active().length) stopWatching();
      emit();
      return ok;
    },
    remove(key) {
      const ok = queue.remove(key);
      pending.delete(key);
      if (!queue.active().length) stopWatching();
      emit();
      return ok;
    },

    async startWatching() {
      if (watcher.active || !queue.active().length) return false;
      const dir = downloadDir();
      await watcher.start(dir);
      const st = watcher.status();
      debug('watcher started: ' + debugDir(dir) + (st.error ? ' (cannot read: ' + st.error.code + ')' : ' (' + st.seen + ' PDF file(s) present)'));
      lastPollLog = '';
      emit();
      // files downloaded before the window was opened count too: look at the folder at once
      await this.poll();
      return true;
    },
    stopWatching() { stopWatching(); emit(); },

    /** One polling round: returns the number of files handled. */
    async poll() {
      if (busy || !watcher.active) return 0;
      busy = true;
      let handled = 0;
      try {
        refresh();
        resetFileNumbers();
        if (!watcher.active) return 0;
        const files = await watcher.poll({ since: baseline() });
        const st = watcher.status();
        const line = `${st.error ? 'error ' + st.error.code : 'ok'} seen=${st.seen} candidates=${st.candidates} ready=${files.length}`;
        if (line !== lastPollLog || files.length) {
          lastPollLog = line;
          debug('poll ' + debugDir(watcher.dir) + ': ' + line);
        }
        for (const f of files) {
          if (!queue.active().length) break;
          try {
            await processFile(f);
            handled++;
          } catch (e) {
            debug(fileLabel(f.path) + ' processing failed (' + errorCode(e) + ')');
            addUnclaimed(f.path, f.mtime, 'error', { message: String(e && e.message || e) });
            watcher.markProcessed(f.path, f.mtime);
          }
        }
        if (!queue.active().length) stopWatching();
      } finally {
        busy = false;
        emit();
      }
      return handled;
    },

    /**
     * "Scan download folder": look at every PDF changed within the last `scanDays` days right now, match it against the
     * waiting items only (auto/ask rules as usual) and report the counts. Files handled before are skipped, except
     * those that found no match earlier (a new item may match them now).
     * @returns {Promise<null | {at: number, n: number, attached: number, pending: number, unclaimed: number} | {at: number, error: object}>}
     */
    async scanRecent() {
      if (busy) return null;
      busy = true;
      scanning = true;
      scanError = null;
      emit();
      try {
        refresh();
        resetFileNumbers();
        const dir = watcher.active ? watcher.dir : downloadDir();
        const r = await watcher.listPdfs(dir);
        if (r.error) {
          scanError = r.error;
          lastScan = { at: now(), error: r.error };
          debug('scan ' + debugDir(dir) + ': cannot read (' + r.error.code + ')');
          return lastScan;
        }
        const t = now();
        const cutoff = t - (prefs().scanDays || 14) * DAY_MS;
        const again = (f) => unclaimed.some((u) => u.path === f.path && u.mtime === f.mtime && u.messageId === 'fulltext-plus-manual-no-match' && u.sig !== waitingSignature());
        const todo = r.files.filter((f) => f.mtime >= cutoff && f.size > 0 && t - f.mtime >= SETTLE_MS
          && (!watcher.isProcessed(f.path, f.mtime) || again(f)));
        const sum = { at: t, n: 0, attached: 0, pending: 0, unclaimed: 0 };
        for (const f of todo) {
          if (!queue.waiting().length) break;
          sum.n++;
          try {
            sum[await processFile(f)]++;
          } catch (e) {
            debug(fileLabel(f.path) + ' processing failed (' + errorCode(e) + ')');
            addUnclaimed(f.path, f.mtime, 'error', { message: String(e && e.message || e) });
            watcher.markProcessed(f.path, f.mtime);
            sum.unclaimed++;
          }
        }
        lastScan = sum;
        debug(`scan ${debugDir(dir)}: ${r.files.length} PDF file(s), ${sum.n} examined, attached=${sum.attached} pending=${sum.pending} unclaimed=${sum.unclaimed}`);
        if (!queue.active().length) stopWatching();
        return sum;
      } finally {
        busy = false;
        scanning = false;
        emit();
      }
    },

    /** A watched preference changed: a new download folder restarts the watcher (and looks at it at once). */
    async prefsChanged(name) {
      const key = String(name || '').replace(/^.*manual\./, 'manual.');
      debug('preference changed: ' + key);
      if (key === 'manual.downloadDir') {
        scanError = null;
        lastScan = null;
        if (watcher.active) {
          stopWatching();
          await this.startWatching();
          return;
        }
      }
      emit();
    },

    /** Confirm a pending file for one of its candidates (may differ from the row it was shown on). */
    async confirmPending(hostKey, candidateKey) {
      const p = pending.get(hostKey);
      const entry = queue.get(candidateKey);
      if (!p || !entry) return { ok: false, message: 'nothing pending' };
      const res = await finishAttach(entry, p.path, p.mtime);
      if (res.ok) {
        pending.delete(hostKey);
        if (hostKey !== candidateKey && queue.get(hostKey)) queue.setStatus(hostKey, ENTRY_STATUS.WAITING);
      } else if (res.readOnly) {
        // the chosen item cannot take the file: the host row waits again and the file is listed as unclaimed
        pending.delete(hostKey);
        if (hostKey !== candidateKey && queue.get(hostKey)) queue.setStatus(hostKey, ENTRY_STATUS.WAITING);
        addUnclaimed(p.path, p.mtime, 'error', { message: res.message, messageId: res.messageId, messageArgs: res.messageArgs });
      }
      if (!queue.active().length) stopWatching();
      emit();
      return res;
    },
    /** "Not this item": the row waits again and the file is listed under unclaimed files. */
    rejectPending(hostKey) {
      const p = pending.get(hostKey);
      if (!p) return false;
      pending.delete(hostKey);
      if (queue.get(hostKey)) queue.setStatus(hostKey, ENTRY_STATUS.WAITING);
      addUnclaimed(p.path, p.mtime, 'none');
      emit();
      return true;
    },

    /** Drag and drop onto a row, or "assign" from the unclaimed list. */
    attachFile,
    dismissUnclaimed(path) {
      unclaimed = unclaimed.filter((u) => u.path !== path);
      emit();
    },
  };
}
