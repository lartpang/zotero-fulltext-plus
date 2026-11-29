// Orchestrates "check citation metadata" (DESIGN §8.3): two evidence rounds through the shared pool and
// host limiter, rule evaluation, review dialog, and user-approved writes. Suggestions are only ever
// applied after the user ticks them; every write is one undoable save (metadataWriter.mjs).

import { Zotero, clock, log, logError, l10n, notify, batches, getHttp, getSchema, getMetadataWriter, openExternalURL } from './env.mjs';
import { readRawPrefs, writeRawPrefs, clearLegacyOnlineLookup, getSettings } from './prefs.mjs';
import { toSnapshot, describeItem, bylineOf } from './snapshot.mjs';
import { openMetadataReview } from './dialogs.mjs';
import { libraryWriteState, WRITE_STATE } from './libraryState.mjs';
import { ITEM_STATUS } from '../core/types.mjs';
import { resolveNetworkMode } from '../core/settings.mjs';
import * as textLib from '../core/text.mjs';
import * as idsLib from '../core/ids.mjs';
import { createCancelController } from '../core/cancel.mjs';
import { createHostLimiter } from '../core/hostLimiter.mjs';
import { runPool } from '../core/pool.mjs';
import { createMetadataEngine } from '../metadata/engine.mjs';
import { planEvidence, mergeEvidence, planFollowUp } from '../metadata/evidence.mjs';
import { computeApplyPlan, planToDiffRows, applyOutcome } from '../metadata/apply.mjs';

function parseJSONArray(s) {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch (e) {
    return [];
  }
}

/**
 * @param {any[]} zItems Zotero.Item objects (non-regular items are ignored)
 */
export async function runMetadataCheck(zItems) {
  const regular = (zItems || []).filter((it) => it && it.isRegularItem());
  if (!regular.length) return null;

  const raw = await readRawPrefs();
  const settings = await getSettings('missing-only');
  // 'ask': the window shows what an online check sends and to whom, and nothing is requested until the user picks
  const networkMode = resolveNetworkMode(raw);
  const disabledRules = parseJSONArray(raw['metadata.disabledRulesJSON']);
  const schema = getSchema();
  const writer = getMetadataWriter();
  const deps = { ids: idsLib, text: textLib };

  const snaps = new Map();
  for (const it of regular) snaps.set(it.key, toSnapshot(it, { Zotero }));

  const engine = createMetadataEngine({ schema, deps, disabledRules });
  const batch = batches.create({
    kind: 'metadata',
    title: await l10n('fulltext-plus-review-heading'),
    rows: [...snaps.values()].map((s) => ({ key: s.key, itemID: s.itemID, title: describeItem(s) })),
  });
  const controller = createCancelController();

  // The network decision: 'online' | 'offline'. With a stored choice it is made already; in 'ask' mode it is made by
  // io.start() from the review window. Cancelling (or closing the window) before a choice means "offline": the check
  // goes on without any request.
  let chosen = networkMode === 'ask' ? null : networkMode;
  let decide;
  const decision = new Promise((resolve) => { decide = resolve; });
  if (chosen) decide(chosen);
  const chooseNetwork = (mode) => {
    if (chosen) return false;
    chosen = mode;
    decide(mode);
    return true;
  };
  batch.setCancelHandler(() => {
    controller.abort();
    chooseNetwork('offline');
  });

  const evidenceByKey = new Map();
  const byId = new Map();
  let result = null;
  const resultListeners = new Set();

  // Progress: requests are the unit of the bar ("Querying evidence n/N"); rows count items whose requests are all done
  const pending = new Map();
  let allDone = 0;
  let allTotal = 0;
  const setPhase = (phaseId, done, total, extra = {}) => batch.setMeta({
    phaseId, phaseArgs: { done, total }, done, total, ...extra,
  });

  async function executeRequests(requests, phaseId) {
    if (!requests.length) return;
    const limiter = createHostLimiter({
      maxConcurrent: settings.maxConcurrentRequests,
      perHostMaxConcurrent: settings.perHostMaxConcurrent,
      hostRules: settings.hostRules,
      clock,
    });
    const http = getHttp();
    let roundDone = 0;
    allTotal += requests.length;
    for (const req of requests) {
      for (const key of req.itemKeys) {
        pending.set(key, (pending.get(key) || 0) + 1);
        batch.update(key, { status: 'running' });
      }
    }
    setPhase(phaseId, roundDone, requests.length);
    const tasks = requests.map((req) => async (signal) => {
      const request = { ...req.request, timeoutMs: req.request.timeoutMs || settings.requestTimeoutMs };
      let resp;
      try {
        resp = await limiter.schedule(
          idsLib.hostOf(request.url),
          (s) => http.request(request, { signal: s }),
          { signal });
      } catch (e) {
        if (signal.aborted) throw e;
        resp = e; // FtpError -> merged as "no evidence"
      }
      mergeEvidence(evidenceByKey, req, resp, deps);
      roundDone++;
      allDone++;
      for (const key of req.itemKeys) {
        const left = (pending.get(key) || 1) - 1;
        pending.set(key, left);
        if (!left) batch.update(key, { status: ITEM_STATUS.SUCCESS });
      }
      setPhase(phaseId, roundDone, requests.length);
    });
    await runPool(tasks, { concurrency: settings.maxConcurrentRequests, signal: controller.signal });
  }

  function deliver(suggestions) {
    for (const sg of suggestions) byId.set(sg.id, sg);
    // Suggestions for items of a read-only library (library.editable false) are flagged up front: the window shows
    // them without a tick box and applying one is refused by the writer in any case.
    const readOnlyKeys = new Set();
    for (const [key, snap] of snaps) {
      if (libraryWriteState(snap.libraryID, Zotero) === WRITE_STATE.READ_ONLY) readOnlyKeys.add(key);
    }
    result = {
      suggestions: suggestions.map((s) => (readOnlyKeys.has(s.itemKey) ? { ...s, readOnly: true, defaultChecked: false } : { ...s })),
    };
    for (const fn of [...resultListeners]) {
      try { fn(result); } catch (e) { /* window closed */ }
    }
  }

  (async () => {
    let suggestions = [];
    try {
      // Nothing is requested before the decision exists; 'offline' (or a cancel before the choice) sends nothing at all
      const online = (await decision) === 'online' && !controller.signal.aborted;
      if (online) {
        const list = [...snaps.values()];
        await executeRequests(planEvidence(list, { settings, deps, disabledRules }), 'fulltext-plus-phase-evidence');
        // after a cancellation the evidence gathered so far is still evaluated
        if (!controller.signal.aborted) {
          const followUps = [];
          for (const snap of list) {
            const ev = evidenceByKey.get(snap.key);
            if (ev) followUps.push(...planFollowUp(snap, ev, deps));
          }
          await executeRequests(followUps, 'fulltext-plus-phase-evidence-followup');
        }
      }

      batch.setMeta({ phaseId: 'fulltext-plus-phase-evaluating', phaseArgs: undefined, done: 0, total: 0 });
      suggestions = engine.evaluateAll([...snaps.values()], evidenceByKey);
      const perItem = new Map();
      for (const sg of suggestions) perItem.set(sg.itemKey, (perItem.get(sg.itemKey) || 0) + 1);
      for (const key of snaps.keys()) {
        const n = perItem.get(key) || 0;
        batch.update(key, {
          status: (pending.get(key) || 0) > 0 ? ITEM_STATUS.CANCELLED : ITEM_STATUS.SUCCESS,
          message: n + ' suggestion(s)',
          messageId: 'fulltext-plus-msg-suggestions',
          messageArgs: { count: n },
        });
      }
      batch.setMeta(controller.signal.aborted
        ? { summaryId: 'fulltext-plus-summary-metadata-cancelled', summaryArgs: { done: allDone, total: allTotal, count: suggestions.length } }
        : { summaryId: 'fulltext-plus-summary-metadata', summaryArgs: { items: snaps.size, count: suggestions.length } });
    } catch (e) {
      logError(e);
      notify('fulltext-plus-notify-title', 'fulltext-plus-notify-error', { error: String(e && e.message || e) });
      batch.setMeta({ summaryId: 'fulltext-plus-summary-metadata', summaryArgs: { items: snaps.size, count: 0 } });
      for (const key of snaps.keys()) {
        const row = batch.get(key);
        if (row && (row.status === 'queued' || row.status === 'running')) {
          batch.update(key, { status: ITEM_STATUS.FAILED, message: String(e && e.message || e) });
        }
      }
    } finally {
      deliver(suggestions);
      batch.finish();
    }
  })();

  // The window opens at once and shows the progress panel; the suggestions arrive through subscribeResult()
  openMetadataReview({
    kind: 'metadata',
    onWindowRegistered: () => batch.windowOpened(),
    onWindowClosed: () => batch.windowClosed(),
    items: [...snaps.values()].map((s) => ({
      key: s.key, itemID: s.itemID, label: describeItem(s), title: String(s.title || ''), byline: bylineOf(s), itemType: s.itemType,
    })),
    subscribe: (fn) => batch.subscribe(fn),
    cancel: () => batch.cancel(),
    isRunning: () => batch.running,
    // 'ask' | 'online' | 'offline' as stored in the preferences when the window opened ('online'/'offline' = a stored choice)
    networkMode,
    /**
     * The user's choice in 'ask' mode. Evidence gathering (or the offline-only evaluation) starts now; before this call
     * no request has been made. With `remember` the choice is written back to the preference 'metadata.networkMode'.
     * @param {'online'|'offline'} mode
     * @param {boolean} [remember]
     * @returns {boolean} false when a mode was already chosen or `mode` is invalid
     */
    start(mode, remember) {
      if (mode !== 'online' && mode !== 'offline') return false;
      if (!chooseNetwork(mode)) return false;
      if (remember) {
        try { writeRawPrefs({ 'metadata.networkMode': mode }); } catch (e) { logError(e); }
      }
      return true;
    },
    /** "Ask me each time again": sets the preference back to 'ask' (this run keeps the mode it has). */
    forgetNetworkChoice() {
      try {
        writeRawPrefs({ 'metadata.networkMode': 'ask' });
        clearLegacyOnlineLookup(); // an old "off" value would otherwise keep reading as 'offline'
        return true;
      } catch (e) {
        logError(e);
        return false;
      }
    },
    subscribeResult(fn) {
      resultListeners.add(fn);
      if (result) fn(result);
      return () => resultListeners.delete(fn);
    },
    getDiff(suggestionID) {
      const sg = byId.get(suggestionID);
      if (!sg) return [];
      const snap = snaps.get(sg.itemKey);
      try {
        return planToDiffRows(snap, computeApplyPlan(snap, [sg], schema));
      } catch (e) {
        logError(e);
        return [];
      }
    },
    async apply(selectedIDs) {
      const groups = new Map();
      for (const id of selectedIDs) {
        const sg = byId.get(id);
        if (!sg || sg.actionable === false) continue;
        if (!groups.has(sg.itemKey)) groups.set(sg.itemKey, []);
        groups.get(sg.itemKey).push(sg);
      }
      const results = [];
      for (const [itemKey, list] of groups) {
        const snap = snaps.get(itemKey);
        let res;
        let plan = null;
        try {
          plan = computeApplyPlan(snap, list, schema);
          res = await writer.applyPlan(plan, { libraryID: snap.libraryID });
        } catch (e) {
          logError(e);
          res = { ok: false, skipped: [], message: String(e && e.message || e) };
        }
        if (res.ok) {
          const live = Zotero.Items.getByLibraryAndKey(snap.libraryID, itemKey);
          if (live) snaps.set(itemKey, toSnapshot(live, { Zotero }));
        }
        results.push({
          itemKey, label: describeItem(snap), ok: res.ok, skipped: res.skipped || [],
          message: res.message || '', messageId: res.messageId || '', readOnly: !!res.readOnly,
          suggestionIds: list.map((s) => s.id),
          // appliedIds (partialIds included) reached the item; droppedIds lost every change to a conflict
          ...applyOutcome(plan, !!res.ok),
        });
      }
      log('metadata apply: ' + results.filter((r) => r.ok).length + '/' + results.length + ' items written');
      return results;
    },
    openURL: (url) => openExternalURL(url),
    /** Select the item in the main Zotero window and bring that window to the front. */
    async revealItem(itemKey) {
      const snap = snaps.get(itemKey);
      if (!snap || !snap.itemID) return false;
      const pane = Zotero.getActiveZoteroPane();
      if (!pane || typeof pane.selectItem !== 'function') return false;
      try {
        await pane.selectItem(snap.itemID);
      } catch (e) {
        logError(e);
        return false;
      }
      try {
        const win = Zotero.getMainWindow();
        if (win) win.focus();
      } catch (e) { /* focusing is a convenience */ }
      return true;
    },
    /** Put text on the clipboard (used by the review window's copy actions). */
    copyText(text) {
      try {
        Zotero.Utilities.Internal.copyTextToClipboard(String(text || ''));
        return true;
      } catch (e) {
        logError(e);
        return false;
      }
    },
  });

  return batch;
}
