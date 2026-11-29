// Source registry. The host application's own resolvers (native-*) are not here: they come from the NativeAdapter.
// DESIGN.md §5.1.9.

import { arxivSource } from './arxiv.mjs';
import { aclSource } from './acl.mjs';
import { aclTitleSource } from './aclTitle.mjs';
import { doiLandingSource } from './doiLanding.mjs';
import { openalexSource } from './openalex.mjs';
import { unpaywallSource } from './unpaywall.mjs';

/** @type {Array<{id: string, plan(ctx: any): {candidates?: any[], requests?: any[]}, parse?(ctx: any, responses: any[]): any[]}>} */
export const SOURCES = [aclSource, arxivSource, doiLandingSource, openalexSource, unpaywallSource, aclTitleSource];

/**
 * Sources enabled in `settings`, lowest priority number first.
 * @param {import('../types.mjs').FindSettings} settings
 */
export function enabledSources(settings) {
  const cfg = new Map((settings.sources || []).map((s) => [s.id, s]));
  return SOURCES
    .filter((s) => { const c = cfg.get(s.id); return c ? c.enabled : true; })
    .sort((a, b) => ((cfg.get(a.id) || {}).priority ?? 1000) - ((cfg.get(b.id) || {}).priority ?? 1000));
}
