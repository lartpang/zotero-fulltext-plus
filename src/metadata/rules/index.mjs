// Rule registry. Order matters only for tie-breaking between equally confident type changes.
import { doiFormatRule } from './doiFormat.mjs';
import { missingDoiRule } from './missingDoi.mjs';
import { doiMismatchRule } from './doiMismatch.mjs';
import { arxivPreprintRule } from './arxivPreprint.mjs';
import { proceedingsAsJournalRule } from './proceedingsAsJournal.mjs';
import { lrecAsJournalRule } from './lrecAsJournal.mjs';
import { workingNotesRule } from './workingNotes.mjs';
import { aclPublishedRule } from './aclPublished.mjs';
import { datasetRule } from './dataset.mjs';
import { webpageRule } from './webpage.mjs';
import { thesisRule } from './thesis.mjs';
import { missingVenueRule } from './missingVenue.mjs';
import { publishedVersionRule } from './publishedVersion.mjs';

/**
 * @typedef {{ id: string, summary: string, offline: boolean,
 *   needs: Array<'doiRecord'|'doiExists'|'titleSearch'|'arxivRecord'|'candidateDoiExists'>,
 *   evaluate(item: import('../../core/types.mjs').ItemSnapshot, ctx: any): import('../../core/types.mjs').Suggestion[] }} Rule
 */

/** @type {Rule[]} */
export const ALL_RULES = [
  doiFormatRule,
  missingDoiRule,
  doiMismatchRule,
  arxivPreprintRule,
  proceedingsAsJournalRule,
  lrecAsJournalRule,
  workingNotesRule,
  aclPublishedRule,
  datasetRule,
  webpageRule,
  thesisRule,
  missingVenueRule,
  publishedVersionRule,
];
