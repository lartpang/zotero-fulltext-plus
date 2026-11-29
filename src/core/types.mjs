// Fulltext Plus — shared contracts (owned by leader; workers MUST NOT edit without leader approval).
//
// This module is loaded both by Node (node:test) and by Zotero 10 (ChromeUtils.importESModule).
// Rules for every module under src/core, src/metadata, src/folder:
//   * pure ECMAScript + the globals URL, URLSearchParams, TextDecoder, TextEncoder only;
//   * no setTimeout / AbortController / fetch / console / process / Buffer / Zotero / Services;
//   * time and cancellation come from injected Clock and CancelSignal (see below);
//   * all network and PDF work goes through injected adapters (HttpAdapter, PdfAdapter, NativeAdapter).
// See DESIGN.md §4 for the full interface description.

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

/** Item-level outcome of a find-fulltext run. */
export const ITEM_STATUS = Object.freeze({
  SUCCESS: 'success',           // a validated PDF was found (and, after W3 import, attached)
  NONE: 'none',                 // no candidate produced a PDF
  TIMEOUT: 'timeout',           // item deadline hit, or every attempted candidate timed out
  NEEDS_MANUAL: 'needs-manual', // blocked by a bot check / CAPTCHA; see manualLinks
  MISMATCH: 'mismatch',         // a PDF was found but its first-page title does not match
  FAILED: 'failed',             // network / HTTP / validation / import errors
  SKIPPED: 'skipped',           // item already has a PDF (missing-only mode) or is not a regular item
  CANCELLED: 'cancelled',       // batch cancelled before or while processing this item
});

/** Outcome of one candidate attempt. */
export const ATTEMPT_OUTCOME = Object.freeze({
  ACCEPTED: 'accepted',
  NOT_PDF: 'not-pdf',
  NO_PDF_ON_PAGE: 'no-pdf-on-page',
  CHALLENGE: 'challenge',
  TITLE_MISMATCH: 'title-mismatch',
  TITLE_UNCERTAIN: 'title-uncertain',
  VALIDATION_FAILED: 'validation-failed',
  TIMEOUT: 'timeout',
  HTTP_ERROR: 'http-error',
  NETWORK_ERROR: 'network-error',
  TOO_LARGE: 'too-large',
  DUPLICATE: 'duplicate',
  CANCELLED: 'cancelled',
});

/** FtpError.code values. */
export const ERROR_CODE = Object.freeze({
  TIMEOUT: 'timeout',
  CANCELLED: 'cancelled',
  NETWORK: 'network',
  HTTP_STATUS: 'http-status',
  NOT_PDF: 'not-pdf',
  CHALLENGE: 'challenge',
  TOO_LARGE: 'too-large',
  VALIDATION_UNAVAILABLE: 'validation-unavailable',
  READ_ONLY_LIBRARY: 'read-only-library', // the item's library does not allow adding files (thrown by the importer)
  INTERNAL: 'internal',
});

/** Candidate source identifiers (also used in the sources preference). */
export const SOURCE_ID = Object.freeze({
  ARXIV: 'arxiv',                 // arXiv id -> arxiv.org/pdf/<id>
  ACL: 'acl',                     // ACL Anthology id (DOI 10.18653/v1/<id> or 10.18653/<id>, aclweb.org rewrite)
  ACL_TITLE: 'acl-title',         // ACL Anthology by title (Crossref prefix:10.18653 + dblp)
  DOI_LANDING: 'doi-landing',     // doi.org landing page -> citation_pdf_url
  OPENALEX: 'openalex',           // OpenAlex locations[].pdf_url
  UNPAYWALL: 'unpaywall',         // Unpaywall oa_locations (needs contact e-mail)
  NATIVE_DOI: 'native-doi',       // Zotero.Attachments.getFileResolvers 'doi'
  NATIVE_URL: 'native-url',       // ... 'url'
  NATIVE_OA: 'native-oa',         // ... 'oa' (Zotero OA service)
  NATIVE_CUSTOM: 'native-custom', // ... extensions.zotero.findPDFs.resolvers
  PAGE_META: 'page-meta',         // derived: PDF link extracted from a fetched landing page
  PAGE_TRANSLATOR: 'page-translator', // derived: Zotero translator on a fetched landing page
});

/** Article version, aligned with Zotero/Unpaywall vocabulary. */
export const VERSION = Object.freeze({
  PUBLISHED: 'publishedVersion',
  ACCEPTED: 'acceptedVersion',
  SUBMITTED: 'submittedVersion',
});

/** Candidate tiers (lower is better). Assigned by rank.mjs. */
export const TIER = Object.freeze({
  OFFICIAL_PDF: 0,
  OFFICIAL_PAGE: 1,
  OTHER_PUBLISHED: 2,
  PREPRINT_OR_ACCEPTED: 3,
  REPOSITORY: 4,
  UNKNOWN: 5,
});

/**
 * Fluent message IDs for user-facing text produced by the pure core (i18n contract, DESIGN §5.1.11).
 * Core sets `messageId` (+ optional `messageArgs`) on ItemFindResult / CandidateAttempt; `message` stays
 * as a technical fallback (error text, HTTP status). W3 renders messageId via Fluent and falls back to message.
 * Both FTL files must define every value below (checked by test/unit/addon/ftl.test.mjs).
 */
export const MESSAGE_ID = Object.freeze({
  STATUS_SUCCESS: 'fulltext-plus-core-status-success',
  STATUS_NONE: 'fulltext-plus-core-status-none',
  STATUS_TIMEOUT: 'fulltext-plus-core-status-timeout',
  STATUS_NEEDS_MANUAL: 'fulltext-plus-core-status-needs-manual',
  STATUS_MISMATCH: 'fulltext-plus-core-status-mismatch',
  STATUS_FAILED: 'fulltext-plus-core-status-failed',
  STATUS_CANCELLED: 'fulltext-plus-core-status-cancelled',
  SKIP_NOT_REGULAR: 'fulltext-plus-core-skip-not-regular',
  SKIP_HAS_OFFICIAL: 'fulltext-plus-core-skip-has-official',
  SKIP_HAS_PDF: 'fulltext-plus-core-skip-has-pdf',
  SKIP_READ_ONLY_LIBRARY: 'fulltext-plus-core-skip-read-only-library', // args: { state: 'read-only' | 'files-read-only' }
  PDF_TOO_SMALL: 'fulltext-plus-core-pdf-too-small',
  NOT_PDF: 'fulltext-plus-core-not-pdf',                 // args: { contentType }
  IMPORTED_UNVERIFIED: 'fulltext-plus-core-imported-unverified',
  SCANNED_NO_TEXT: 'fulltext-plus-core-scanned-no-text',
  IMPORT_FAILED: 'fulltext-plus-core-import-failed',     // args: { error }
});

export const SUGGESTION_SEVERITY = Object.freeze({ ERROR: 'error', WARNING: 'warning', INFO: 'info' });

export const FOLDER_MATCH_STATUS = Object.freeze({
  MATCHED: 'matched',
  AMBIGUOUS: 'ambiguous',
  UNMATCHED: 'unmatched',
  ITEM_HAS_PDF: 'item-has-pdf',
  VOLUME: 'volume',               // whole proceedings volume; see FolderMatch.volume
});

// ---------------------------------------------------------------------------
// Error type
// ---------------------------------------------------------------------------

export class FtpError extends Error {
  /**
   * @param {string} code one of ERROR_CODE
   * @param {string} [message]
   * @param {{status?: number, url?: string, cause?: any}} [extra]
   */
  constructor(code, message, extra = {}) {
    super(message || code);
    this.name = 'FtpError';
    this.code = code;
    if (extra.status !== undefined) this.status = extra.status;
    if (extra.url !== undefined) this.url = extra.url;
    if (extra.cause !== undefined) this.cause = extra.cause;
  }
}

export function isFtpError(e, code) {
  return !!e && e.name === 'FtpError' && (code === undefined || e.code === code);
}

// ---------------------------------------------------------------------------
// Preferences: single source of truth for keys and defaults.
// addon/prefs.js (W3) must declare exactly these keys with these defaults
// (W3 test test/unit/addon/prefs.test.mjs checks it). Full key = PREF_PREFIX + key.
// Floats are stored as integer percentages; JSON values as strings.
// ---------------------------------------------------------------------------

export const PREF_PREFIX = 'extensions.fulltext-plus.';

export const DEFAULT_SOURCES = Object.freeze([
  { id: 'acl', enabled: true, priority: 10 },
  { id: 'arxiv', enabled: true, priority: 20 },
  { id: 'native-doi', enabled: true, priority: 30 },
  { id: 'doi-landing', enabled: true, priority: 35 },
  { id: 'native-url', enabled: true, priority: 40 },
  { id: 'openalex', enabled: true, priority: 50 },
  { id: 'unpaywall', enabled: true, priority: 60 },
  { id: 'native-oa', enabled: true, priority: 70 },
  { id: 'native-custom', enabled: true, priority: 80 },
  { id: 'acl-title', enabled: true, priority: 90 },
]);

export const DEFAULT_HOST_RULES = Object.freeze({
  'arxiv.org': { maxConcurrent: 1, minIntervalMs: 1000 },
  'export.arxiv.org': { maxConcurrent: 1, minIntervalMs: 3000 },
  'api.crossref.org': { maxConcurrent: 3, minIntervalMs: 0 },
  'api.openalex.org': { maxConcurrent: 3, minIntervalMs: 0 },
  'api.unpaywall.org': { maxConcurrent: 2, minIntervalMs: 0 },
  'dblp.org': { maxConcurrent: 1, minIntervalMs: 1000 },
});

/** key -> default value. Types: number = int pref, boolean = bool pref, string = string pref. */
export const PREF_DEFAULTS = Object.freeze({
  'sourcesJSON': JSON.stringify(DEFAULT_SOURCES),
  'useNativeTranslators': true,
  'maxConcurrentItems': 6,
  'maxConcurrentRequests': 12,
  'perHostMaxConcurrent': 2,
  'hostRulesJSON': JSON.stringify(DEFAULT_HOST_RULES),
  'requestTimeoutMs': 20000,
  'downloadTimeoutMs': 90000,
  'itemTimeoutMs': 180000,
  'maxCandidatesPerItem': 8,
  'maxPdfMB': 150,
  'titleAcceptPercent': 85,
  'titleRejectPercent': 60,
  'allowUnverifiedImport': false,
  'attachmentTitle': 'Full Text PDF',
  'contactEmail': '',
  'openalexApiKey': '',
  // 'ask' | 'online' | 'offline': what a citation-metadata check does about the network. (The former boolean
  // 'metadata.onlineLookup' is no longer declared; prefs.mjs still reads an explicit `false` of it, see resolveNetworkMode.)
  'metadata.networkMode': 'ask',
  'metadata.disabledRulesJSON': '[]',
  'folder.lastDir': '',
  'folder.recursive': false,
  'folder.volumeMinPages': 40,
  'debugLog': false,
  // manual-download helper (D5)
  'manual.downloadDir': '',        // '' = <home>/Downloads
  'manual.claimMode': 'auto',      // 'auto' | 'ask'
  'manual.pollIntervalMs': 2000,
  'manual.openBatchSize': 5,
  'manual.queueJSON': '[]',
  'manual.scanDays': 14,           // "Scan download folder" looks at PDFs changed within this many days
});

// ---------------------------------------------------------------------------
// JSDoc typedefs (no runtime value). Import with:
//   /** @typedef {import('../core/types.mjs').ItemSnapshot} ItemSnapshot */
// ---------------------------------------------------------------------------

/**
 * Plain-object view of a Zotero regular item. Same shape as test/fixtures/collection_1001.json:
 * the output of Zotero.Item#toJSON() plus `_attachments`, `itemID`, `libraryID`.
 * Any Zotero field name may appear as a top-level string property (missing = empty).
 * @typedef {Object} ItemSnapshot
 * @property {string} key
 * @property {number} [itemID]
 * @property {number} [libraryID]
 * @property {string} itemType            Zotero item type name, e.g. 'conferencePaper'
 * @property {string} title
 * @property {Array<{firstName?: string, lastName?: string, name?: string, creatorType: string}>} creators
 * @property {string} [date]
 * @property {string} [DOI]
 * @property {string} [url]
 * @property {string} [extra]
 * @property {AttachmentSnapshot[]} _attachments  child attachments (not trashed)
 */

/**
 * @typedef {Object} AttachmentSnapshot
 * @property {string} key
 * @property {number} [itemID]
 * @property {string} linkMode     'imported_file'|'imported_url'|'linked_file'|'linked_url'|'embedded_image'
 * @property {string} contentType  e.g. 'application/pdf'
 * @property {string} title
 * @property {string} [url]        source URL; for files the importer fetched from an official location it ends in the
 *                                 "#ftp-official[=<sourceId>]" marker (rank.mjs#markOfficialURL / hasOfficialMark)
 * @property {string} [filename]
 */

/**
 * Identifiers extracted from an item (src/core/ids.mjs#extractIdentifiers).
 * @typedef {Object} ItemIdentifiers
 * @property {string|null} doi          cleaned, lower-cased DOI, e.g. '10.18653/v1/2021.acl-long.1'
 * @property {string|null} doiPrefix    e.g. '10.18653'
 * @property {string|null} arxivId      e.g. '2503.05731' or 'cs/0601001' (no version suffix)
 * @property {string|null} aclId        e.g. 'W16-5618', '2025.findings-emnlp.1296'
 * @property {boolean} doiIsArxiv       DOI is 10.48550/arXiv.*
 */

/**
 * A place where a PDF may be found.
 * @typedef {Object} Candidate
 * @property {string} url               normalized URL (https, rewritten by ids.mjs#rewriteCandidateURL)
 * @property {'pdf'|'page'} kind        'pdf' = expected to be a file; 'page' = landing page to resolve
 * @property {string} sourceId          one of SOURCE_ID
 * @property {string} host              lower-case host of url
 * @property {string|null} version      one of VERSION or null
 * @property {boolean} official         host is the version of record for this item
 * @property {number} [tier]            TIER, assigned by rank
 * @property {number} [score]           tie-break score, higher is better, assigned by rank
 * @property {string} [referrer]
 * @property {string} [note]            free text for the results dialog (e.g. custom resolver name)
 * @property {string} [parentURL]       for derived candidates: the landing page they came from
 * @property {boolean} [isRepository]   institutional/self-archive copy (ranked as TIER.REPOSITORY); added at W1's request
 */

/**
 * @typedef {Object} RequestDescriptor
 * @property {'GET'|'POST'|'HEAD'} method
 * @property {string} url
 * @property {Object<string,string>} [headers]
 * @property {string} [body]
 * @property {'json'|'text'|'arraybuffer'} responseType
 * @property {number} [timeoutMs]       hard per-request timeout; defaults to settings.requestTimeoutMs
 * @property {number} [maxBytes]        abort with FtpError('too-large') if exceeded
 * @property {string} purpose           short tag for logs/results, e.g. 'openalex-doi', 'pdf-download'
 */

/**
 * @typedef {Object} HttpResponse
 * @property {number} status            any status is returned (adapter never throws on 4xx/5xx)
 * @property {string} url               final URL after redirects
 * @property {Object<string,string>} headers  lower-cased header names
 * @property {string} contentType       lower-cased, parameters stripped ('' if absent)
 * @property {any} body                 parsed JSON | string | Uint8Array, per responseType
 */

/**
 * Injected HTTP layer. Zotero impl: src/zotero/http.mjs (Zotero.HTTP.request). Node tests: test/helpers/fakeHttp.mjs.
 * Must reject with FtpError('timeout'|'cancelled'|'network'|'too-large') and must actually abort the
 * underlying request when `signal` aborts.
 * @typedef {Object} HttpAdapter
 * @property {(req: RequestDescriptor, opts: {signal: CancelSignal}) => Promise<HttpResponse>} request
 */

/**
 * Injected PDF layer. Zotero impl: src/zotero/pdf.mjs (Zotero.PDFWorker). All methods take a copy-safe
 * Uint8Array (the adapter copies before transferring to the worker).
 * @typedef {Object} PdfAdapter
 * @property {(bytes: Uint8Array, opts: {maxPages?: number, pageIndexes?: number[], signal?: CancelSignal}) => Promise<PdfText>} extractText
 * @property {(bytes: Uint8Array, opts?: {signal?: CancelSignal}) => Promise<PdfRecognizerData>} [getRecognizerData]
 * @property {(bytes: Uint8Array, keepStartIndex: number, keepEndIndex: number) => Promise<Uint8Array>} [slicePages]
 */

/**
 * @typedef {Object} PdfText
 * @property {string[]} pages           text of each extracted page, in order (split on '\f')
 * @property {number} totalPages
 */

/**
 * Output of the document worker's 'pdf.getRecognizerData' (first <=5 pages). See DESIGN.md §4.1.
 * pages[i] = [width, height, [[[[0,0,0,0, lines]]]]]; lines[j] = [words]; word =
 * [xMin, yMin, xMax, yMax, fontSize, spaceAfter, baseline, rotation, underlined, bold, italic, colorIndex, fontIndex, text]
 * @typedef {Object} PdfRecognizerData
 * @property {Object<string,string>} metadata   PDF Info dict, e.g. {Title, Author}
 * @property {number} totalPages
 * @property {Array} pages
 */

/**
 * Injected access to Zotero's native "Find Available PDF" sources. Zotero impl: src/zotero/native.mjs.
 * @typedef {Object} NativeAdapter
 * @property {(item: ItemSnapshot, opts: {signal: CancelSignal, methods?: Array<'doi'|'url'|'oa'|'custom'>}) => Promise<Candidate[]>} getResolverCandidates
 *           `methods` = getFileResolvers methods for the enabled native-* sources (native-doi->doi, native-url->url,
 *           native-oa->oa, native-custom->custom); an empty list must return [] without calling Zotero.
 * @property {(html: string, url: string, opts: {signal: CancelSignal}) => Promise<{url: string}|null>} [findFileOnPage]
 */

/**
 * @typedef {Object} Clock
 * @property {() => number} now
 * @property {(fn: Function, ms: number) => any} setTimeout
 * @property {(handle: any) => void} clearTimeout
 */

/**
 * Minimal cancellation primitive implemented in src/core/cancel.mjs (no AbortController dependency).
 * @typedef {Object} CancelSignal
 * @property {boolean} aborted
 * @property {any} reason                 FtpError('cancelled'|'timeout') once aborted
 * @property {(fn: (reason: any) => void) => (() => void)} onAbort  returns unsubscribe; fires immediately if already aborted
 * @property {() => void} throwIfAborted
 */

/**
 * @typedef {Object} SourceConfig
 * @property {string} id                  SOURCE_ID
 * @property {boolean} enabled
 * @property {number} priority            lower runs/ranks first within a tier
 */

/**
 * Parsed, validated settings (src/core/settings.mjs#normalizeSettings(rawPrefs)).
 * @typedef {Object} FindSettings
 * @property {SourceConfig[]} sources
 * @property {boolean} useNativeTranslators
 * @property {number} maxConcurrentItems
 * @property {number} maxConcurrentRequests
 * @property {number} perHostMaxConcurrent
 * @property {Object<string,{maxConcurrent?: number, minIntervalMs?: number}>} hostRules
 * @property {number} requestTimeoutMs
 * @property {number} downloadTimeoutMs
 * @property {number} itemTimeoutMs
 * @property {number} maxCandidatesPerItem
 * @property {number} maxPdfBytes
 * @property {number} titleAccept          0..1
 * @property {number} titleReject          0..1
 * @property {boolean} allowUnverifiedImport
 * @property {'missing-only'|'replace-with-official'} mode
 * @property {string} contactEmail        '' = not configured (Unpaywall disabled, no mailto)
 * @property {string} openalexApiKey      '' = not configured
 * @property {string} pluginVersion       '' = unknown; only used for the User-Agent of requests to Crossref / OpenAlex
 */

/**
 * @typedef {Object} CandidateAttempt
 * @property {Candidate} candidate
 * @property {string} outcome             ATTEMPT_OUTCOME
 * @property {number} [httpStatus]
 * @property {string} [finalURL]
 * @property {string} [landingURL]        page a human should open (for challenge / http errors)
 * @property {string} [challengeKind]     'anubis'|'cloudflare'|'captcha'|'akamai'|'datadome'|'perimeterx'|'meta-refresh'|'other'
 * @property {number} [titleScore]
 * @property {number} [elapsedMs]
 * @property {string} [message]          technical fallback text
 * @property {string} [messageId]        MESSAGE_ID value (preferred for display)
 * @property {Object} [messageArgs]      Fluent arguments for messageId
 */

/**
 * @typedef {Object} AcceptedPdf
 * @property {Candidate} candidate
 * @property {Uint8Array} bytes
 * @property {string} finalURL
 * @property {number|null} titleScore     null only when allowUnverifiedImport let an unverified PDF through
 * @property {number} totalPages
 */

/**
 * @typedef {Object} ItemFindResult
 * @property {string} itemKey
 * @property {number} [itemID]
 * @property {string} title
 * @property {string} status              ITEM_STATUS
 * @property {AcceptedPdf} [accepted]     present iff a PDF passed validation
 * @property {AcceptedPdf} [rejected]     best title-mismatched PDF (kept so the user may still attach it)
 * @property {CandidateAttempt[]} attempts
 * @property {string[]} manualLinks       landing pages for manual download (challenge/http errors)
 * @property {number} durationMs
 * @property {string} [message]          technical fallback text
 * @property {string} [messageId]        MESSAGE_ID value (preferred for display)
 * @property {Object} [messageArgs]
 * @property {number} [attachmentID]      set by W3 after import
 */

/**
 * @typedef {Object} BatchSummary
 * @property {number} total
 * @property {Object<string, number>} counts   ITEM_STATUS -> count
 * @property {ItemFindResult[]} results         in input order
 * @property {number} startedAt
 * @property {number} finishedAt
 * @property {boolean} cancelled
 */

/**
 * @typedef {Object} ProgressEvent
 * @property {'item-start'|'item-done'|'attempt'|'batch-done'} type
 * @property {string} [itemKey]
 * @property {ItemFindResult} [result]
 * @property {CandidateAttempt} [attempt]
 * @property {number} done
 * @property {number} total
 * @property {number} running
 */

// ---- metadata -------------------------------------------------------------

/**
 * Normalized bibliographic record from Crossref / DataCite (via doi.org CSL-JSON) / OpenAlex / arXiv / dblp.
 * @typedef {Object} BibRecord
 * @property {'csl'|'crossref'|'openalex'|'arxiv'|'dblp'} source
 * @property {string|null} doi
 * @property {string} title
 * @property {string} type               CSL type, e.g. 'paper-conference', 'article-journal', 'book', 'dataset', 'thesis', 'review-book'
 * @property {string} [containerTitle]
 * @property {string} [eventName]
 * @property {string} [publisher]
 * @property {number|null} year
 * @property {string[]} authorsLast
 * @property {string} [url]
 * @property {string} [isbn]
 * @property {string} [repository]       for datasets/preprints
 * @property {string} [journalRef]       arXiv journal_ref
 */

/**
 * Online evidence gathered for one item. Every property is optional; absent = not looked up.
 * @typedef {Object} Evidence
 * @property {BibRecord|null} [doiRecord]       CSL-JSON of the item's current DOI (null = lookup returned 404)
 * @property {boolean|null} [doiExists]         doi.org handle API result for the item's current DOI
 * @property {BibRecord[]} [titleSearch]        Crossref + OpenAlex title search hits
 * @property {Object<string, boolean>} [candidateDoiExists]  DOI -> handle check, for DOIs proposed by rules
 * @property {Object<string, BibRecord|null>} [publishedRecords]  DOI -> the formal version's own record (CSL), for
 *           a published DOI taken from the arXiv record; null = doi.org answered 404
 * @property {BibRecord|null} [arxivRecord]     arXiv API record (doi / journal_ref of published version)
 */

/**
 * @typedef {Object} EvidenceRequest
 * @property {'doi-csl'|'doi-handle'|'crossref-title'|'openalex-doi'|'openalex-title'|'arxiv-api'|'candidate-doi-handle'} kind
 * @property {string[]} itemKeys          items this request serves (arxiv-api may batch several)
 * @property {RequestDescriptor} request
 */

/**
 * @typedef {Object} FieldChange
 * @property {string} field
 * @property {string} from               current value ('' if empty)
 * @property {string} to
 */

/**
 * @typedef {Object} Suggestion
 * @property {string} id                 stable: `${ruleId}:${itemKey}`
 * @property {string} ruleId
 * @property {string} itemKey
 * @property {string} severity           SUGGESTION_SEVERITY
 * @property {number} confidence         0..1
 * @property {string} summary            short Chinese title for the review dialog, e.g. 'ICWSM 论文应为会议论文'
 * @property {string} message            Chinese explanation
 * @property {{from: string, to: string}|null} typeChange
 * @property {FieldChange[]} changes      field writes, valid for the target type
 * @property {FieldChange[]} preserved    fields dropped by the type change, kept by appending to `extra`
 * @property {Array<{source: string, url?: string, note: string}>} evidence
 * @property {boolean} defaultChecked
 * @property {boolean} actionable        false = report only (no automatic fix available)
 */

/**
 * Field-validity oracle. Node tests: built from test/fixtures/zotero_schema_fields.json
 * (src/metadata/schema.mjs#createSchemaFromJSON). Zotero: src/zotero/schema.mjs using Zotero.ItemFields.
 * @typedef {Object} SchemaInfo
 * @property {(itemType: string) => boolean} isValidType
 * @property {(itemType: string, field: string) => boolean} isValidField
 * @property {(fromType: string, field: string, toType: string) => string|null} mapField  field that receives the value on setType via
 *           the shared base field (e.g. journalArticle.publicationTitle -> conferencePaper.proceedingsTitle), else null
 */

/**
 * Result of src/metadata/apply.mjs#computeApplyPlan — W3 executes it verbatim.
 * @typedef {Object} ApplyPlan
 * @property {string} itemKey
 * @property {string|null} setType
 * @property {Array<{field: string, value: string}>} setFields   applied after setType, in order
 * @property {string[]} extraAppendLines                         appended to `extra`, de-duplicated
 * @property {Array<{field: string, expected: string}>} preconditions  current values that must still hold
 * @property {string[]} suggestionIds
 */

// ---- folder ---------------------------------------------------------------

/**
 * @typedef {Object} LocalPdfInfo
 * @property {string} path
 * @property {string} fileName
 * @property {number} size
 * @property {number} totalPages
 * @property {string[]} pages             text of the extracted pages (first 2, or all for volumes)
 * @property {boolean} fullTextExtracted  true when `pages` covers every page
 * @property {Object<string,string>} pdfMetadata
 * @property {string[]} titleCandidates   from core/pdfText.mjs#extractTitleCandidates (largest-font lines first)
 */

/**
 * @typedef {Object} VolumeSegment
 * @property {string} itemKey
 * @property {number} startIndex          0-based page index, inclusive
 * @property {number} endIndex            inclusive
 * @property {number} score
 * @property {'pages-field'|'next-title'|'printed-page-numbers'|'fixed-cap'} method
 */

/**
 * @typedef {Object} FolderMatch
 * @property {string} path
 * @property {string} status             FOLDER_MATCH_STATUS
 * @property {string|null} itemKey
 * @property {number} score
 * @property {'doi-in-text'|'arxiv-in-text'|'first-page-title'|'pdf-metadata-title'|'filename'|null} method
 * @property {Array<{itemKey: string, score: number}>} alternatives
 * @property {{totalPages: number, reason: string, segments: VolumeSegment[]}} [volume]
 * @property {string} [message]
 */

