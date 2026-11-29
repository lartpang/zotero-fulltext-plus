// Fulltext Plus — W2: static venue knowledge used by the metadata rules. Pure data and tiny helpers.

// ---- LREC --------------------------------------------------------------------------------------------
// year -> proceedings title (ACL Anthology wording). LREC 2020 is quoted in DESIGN §5.2.4.
export const LREC_PROCEEDINGS = Object.freeze({
  2008: 'Proceedings of the Sixth International Conference on Language Resources and Evaluation (LREC\'08)',
  2010: 'Proceedings of the Seventh International Conference on Language Resources and Evaluation (LREC\'10)',
  2012: 'Proceedings of the Eighth International Conference on Language Resources and Evaluation (LREC\'12)',
  2014: 'Proceedings of the Ninth International Conference on Language Resources and Evaluation (LREC\'14)',
  2016: 'Proceedings of the Tenth International Conference on Language Resources and Evaluation (LREC\'16)',
  2018: 'Proceedings of the Eleventh International Conference on Language Resources and Evaluation (LREC 2018)',
  2020: 'Proceedings of the Twelfth Language Resources and Evaluation Conference',
  2022: 'Proceedings of the Thirteenth Language Resources and Evaluation Conference',
  2024: 'Proceedings of the 2024 Joint International Conference on Computational Linguistics, Language Resources and Evaluation (LREC-COLING 2024)',
});

export const LREC_PUBLISHER = 'European Language Resources Association';

/** @param {number|null} year */
export function lrecProceedings(year) {
  return (year && LREC_PROCEEDINGS[year]) || '';
}

export function lrecConferenceName(year) {
  return year ? `LREC ${year}` : 'LREC';
}

// ---- AAAI family (journal-like "Proceedings of ..." that are conferences) -----------------------------
// DOI prefix (lower case) -> conference metadata.
export const AAAI_DOI_VENUES = Object.freeze([
  { prefix: '10.1609/icwsm', conferenceName: 'International AAAI Conference on Web and Social Media (ICWSM)', publisher: 'AAAI Press' },
  { prefix: '10.1609/aaai', conferenceName: 'AAAI Conference on Artificial Intelligence (AAAI)', publisher: 'AAAI Press' },
  { prefix: '10.1609/aies', conferenceName: 'AAAI/ACM Conference on AI, Ethics, and Society (AIES)', publisher: 'AAAI Press' },
  { prefix: '10.1609/hcomp', conferenceName: 'AAAI Conference on Human Computation and Crowdsourcing (HCOMP)', publisher: 'AAAI Press' },
]);

/** @param {string} doi lower-case DOI */
export function aaaiVenueForDoi(doi) {
  const d = String(doi || '').toLowerCase();
  return AAAI_DOI_VENUES.find((v) => d.startsWith(v.prefix)) || null;
}

// ---- ICWSM workshop papers: DOI 10.36190/<year>.<n> (registered with mEDRA) -------------------------------
// The mEDRA record has no container title (type "book"; the proceedings name sits in "publisher"), so the
// proceedings title is derived from the year. ICWSM 2007 was the 1st, so ICWSM <year> is the (year-2006)th.
function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

/**
 * @param {string} doi
 * @returns {{proceedingsTitle: string, conferenceName: string, publisher: string}|null}
 */
export function icwsmWorkshopVenueForDoi(doi) {
  const m = /^10\.36190\/((?:19|20)\d\d)\.\d+$/i.exec(String(doi || '').trim());
  if (!m) return null;
  const year = Number(m[1]);
  const edition = year - 2006;
  if (edition < 1) return null;
  return {
    proceedingsTitle: `Workshop Proceedings of the ${ordinal(edition)} International AAAI Conference on Web and Social Media`,
    conferenceName: `ICWSM ${year} Workshops`,
    publisher: '',
  };
}

/**
 * The workshop name in an arXiv journal_ref such as
 * "Proceedings of the 2nd Workshop on Misinformation Detection in the Era of LLMs (MisD 2026), 20th International AAAI ...".
 * Only the clear "<…> Workshop on <name> (<ACRONYM> <year>)" shape is used; anything else returns ''.
 * @param {string} journalRef
 */
export function workshopNameFromJournalRef(journalRef) {
  const s = String(journalRef || '').replace(/\s+/g, ' ').trim();
  const m = /((?:\d+(?:st|nd|rd|th) )?(?:International |Joint )?(?:Workshop|Symposium) on [^,()]+?\s*\([A-Za-z][\w&.\-]*\s*'?\d{2,4}\))/i.exec(s);
  return m ? m[1].trim() : '';
}

// ---- journals whose title starts with "Proceedings"/"Proc." but which really are journals ------------------
export const JOURNAL_WHITELIST = Object.freeze([
  /^proceedings of the acm on\b/i,                       // PACM HCI, PACMPL, POMACS, ...
  /^pacm\b/i,
  /^proceedings of the national academy of sciences/i,   // PNAS
  /^pnas\b/i,
  /^proceedings of the vldb endowment/i,                 // PVLDB
  /^pvldb\b/i,
  /^proceedings of the ieee\b(?!\s+(international|conference|symposium|workshop))/i,
  /^proc(?:eedings|\.)?\s+(?:of\s+)?(?:the\s+)?r(?:oyal|\.)\s*soc/i,   // Proc. R. Soc. A/B, Proceedings of the Royal Society
  /^proceedings of the (?:american|london|edinburgh|cambridge|japan|indian|national) (?:mathematical|math|academy|philosophical)/i,
  /^proceedings of the institution of\b/i,
  /^proceedings of the combustion institute/i,
  /^proceedings of the international astronomical union/i,
  /^proceedings of the (?:physiological|nutrition|geologists)/i,
  /^proceedings of the (?:japan|royal|american) /i,
  /^proceedings of the aristotelian society/i,
  /^proceedings of the (?:annual )?meeting of the american society/i,
]);

export function isWhitelistedJournal(publicationTitle) {
  const t = String(publicationTitle || '').trim();
  return JOURNAL_WHITELIST.some((re) => re.test(t));
}

/** "Proceedings of the ... Conference/Workshop/Symposium ..." : a very strong conference signal. */
export function looksLikeConferenceProceedings(title) {
  return /\b(conference|workshop|symposium|meeting|congress|colloquium)\b/i.test(String(title || ''));
}

// ---- ACL family ----------------------------------------------------------------------------------------
export const JOURNAL_VENUES = Object.freeze({
  tacl: 'Transactions of the Association for Computational Linguistics',
  cl: 'Computational Linguistics',
});

// ---- hosts ----------------------------------------------------------------------------------------------
export const DATASET_REPOSITORIES = Object.freeze({
  '10.17632': 'Mendeley Data',
  '10.24432': 'UCI Machine Learning Repository',
  '10.5281': 'Zenodo',
});

/** DOI prefixes of institutional thesis repositories -> university. */
export const THESIS_DOI_PREFIXES = Object.freeze({
  '10.34726': 'TU Wien',
});

export const CEUR_SERIES = 'CEUR Workshop Proceedings';

export function clefWorkingNotes(year) {
  return year ? `Working Notes of CLEF ${year}` : '';
}
