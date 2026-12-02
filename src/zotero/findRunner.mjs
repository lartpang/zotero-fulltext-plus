// Orchestrates "find full text" (DESIGN §8.1, §8.2): snapshots -> core pipeline -> import -> batch window.
// Network and PDF work is done by the core pipeline through the adapters; this module only wires
// things together, imports validated PDFs (never replacing or deleting anything) and feeds the UI.

import { Zotero, clock, log, logError, l10n, notify, batches, getHttp, getPdf, getImporter, openExternalURL } from './env.mjs';
import { readRawPrefs, getSettings } from './prefs.mjs';
import { createZoteroNative } from './native.mjs';
import { toSnapshot, describeItem } from './snapshot.mjs';
import { AlreadyHasFulltext } from './importer.mjs';
import { splitByLibraryWritable, readOnlyFindResult, readOnlyMessage, isReadOnlyError } from './libraryState.mjs';
import { openBatchWindow, openWindowCount } from './dialogs.mjs';
import { getManual } from './manualRunner.mjs';
import { createRejectedStore } from './batchState.mjs';
import { ITEM_STATUS, MESSAGE_ID } from '../core/types.mjs';
import { runFindBatch } from '../core/findPipeline.mjs';
import { createHostLimiter } from '../core/hostLimiter.mjs';
import { createCancelController } from '../core/cancel.mjs';
import { extractIdentifiers, displayURL, displayLinks } from '../core/ids.mjs';
import { isOfficialAttachment } from '../core/rank.mjs';

const pct = (x) => (typeof x === 'number' ? Math.round(x * 100) : null);

/**
 * Row data for the window. Every link in it is shown in its sanitized form (no signature, token or fragment), so
 * what the window displays and what "Copy list" puts on the clipboard carries none. `remember(shown, original)` is told
 * which original link a shown landing page stands for; the originals stay in memory, see `io.openURL` below.
 */
function simplifyAttempt(a, remember) {
  const c = a.candidate || {};
  const landingURL = displayURL(a.landingURL || '');
  if (remember && landingURL && landingURL !== a.landingURL) remember(landingURL, a.landingURL);
  return {
    sourceId: c.sourceId || '',
    kind: c.kind || '',
    url: displayURL(c.url || ''),
    host: c.host || '',
    outcome: a.outcome,
    httpStatus: a.httpStatus ?? null,
    titleScore: pct(a.titleScore),
    landingURL,
    challengeKind: a.challengeKind || '',
    finalURL: displayURL(a.finalURL || ''),
    elapsedMs: a.elapsedMs ?? null,
    message: a.message || '',
    messageId: a.messageId || '',
    messageArgs: a.messageArgs || null,
  };
}

function stripBytes(accepted) {
  return accepted ? { ...accepted, bytes: new Uint8Array(0) } : accepted;
}

/**
 * @param {any[]} zItems Zotero.Item objects (non-regular items are ignored)
 * @param {{ mode?: 'missing-only'|'replace-with-official', showWindow?: boolean }} [opts]
 *   showWindow false: no batch window (another plugin shows its own progress; see api.mjs); the batch, the manual
 *   download queue and the toast at the end work as usual.
 * @returns the batch; `batch.finished` resolves when the first run is over.
 */
export async function runFind(zItems, { mode = 'missing-only', showWindow = true } = {}) {
  const regular = (zItems || []).filter((it) => it && it.isRegularItem());
  if (!regular.length) return null;

  const raw = await readRawPrefs();
  const settings = await getSettings(mode);
  const attachmentTitle = raw.attachmentTitle || 'Full Text PDF';
  const importer = getImporter();

  /** @type {Map<string, any>} */
  const snaps = new Map();
  for (const it of regular) snaps.set(it.key, toSnapshot(it, { Zotero }));
  const rejectedStore = createRejectedStore();

  const kind = mode === 'replace-with-official' ? 'replace' : 'find';
  const batch = batches.create({
    kind,
    title: await l10n(kind === 'replace' ? 'fulltext-plus-batch-title-replace' : 'fulltext-plus-batch-title-find', { count: snaps.size }),
    rows: [...snaps.values()].map((s) => ({ key: s.key, itemID: s.itemID, title: describeItem(s) })),
  });

  // ---- import hook ---------------------------------------------------------------------------------
  async function importAccepted(result) {
    const snap = snaps.get(result.itemKey);
    const live = Zotero.Items.get(snap.itemID);
    if (!live || !live.isRegularItem()) throw new AlreadyHasFulltext('item no longer available');
    const replace = mode === 'replace-with-official';
    const cand = result.accepted.candidate || {};
    return importer.attachPdf(snap.itemID, result.accepted.bytes, {
      title: attachmentTitle,
      // The URL the candidate was published under, not the redirect target (which may carry signed tokens)
      sourceURL: cand.url || result.accepted.finalURL,
      onlyIfNoFulltext: !replace,
      // Only an official accepted candidate is marked (see core/rank.mjs#markOfficialURL)
      ...(cand.official ? { officialFrom: cand.sourceId || true } : {}),
      // Add-only: skip when an official PDF is already attached; any other PDF stays where it is.
      // Evaluated inside the importer's per-parent lock, so a concurrent batch's fresh import is seen.
      ...(replace ? {
        beforeImport: () => {
          const liveSnap = toSnapshot(live, { Zotero });
          const ids = extractIdentifiers(liveSnap);
          const hasOfficial = liveSnap._attachments.some(
            (a) => a.contentType === 'application/pdf' && isOfficialAttachment(liveSnap, ids, a));
          if (hasOfficial) throw new AlreadyHasFulltext('official version already attached');
        },
      } : {}),
    });
  }

  // Shown landing page -> original link, for opening the page in this session only (the original may carry a
  // signature; it is never displayed, copied or stored).
  const originalLinks = new Map();
  const remember = (shown, original) => { originalLinks.set(shown, original); };

  function applyResult(r) {
    const accepted = r.accepted;
    const attempts = (r.attempts || []).map((a) => simplifyAttempt(a, remember));
    const last = attempts[attempts.length - 1];
    // Landing pages for the manual download: DOI link first (when the item has one), the others sanitized
    const snap = snaps.get(r.itemKey);
    const doi = (r.manualLinks || []).length && snap ? extractIdentifiers(snap).doi : null;
    const shownLinks = displayLinks(r.manualLinks || [], doi);
    for (const [shown, original] of Object.entries(shownLinks.open)) remember(shown, original);
    batch.update(r.itemKey, {
      status: r.status,
      source: (accepted && accepted.candidate && accepted.candidate.sourceId) || (last && last.sourceId) || '',
      host: (accepted && accepted.candidate && accepted.candidate.host) || (last && last.host) || '',
      score: pct(accepted ? accepted.titleScore : (r.rejected ? r.rejected.titleScore : null)),
      elapsedMs: r.durationMs ?? null,
      attempts,
      manualLinks: shownLinks.links,
      message: r.message || '',
      messageId: r.messageId || '',
      messageArgs: r.messageArgs || null,
      attachmentID: r.attachmentID ?? null,
      hasRejected: rejectedStore.has(r.itemKey),
    });
  }

  async function handleResult(r, signal) {
    let result = r;
    if (r.status === ITEM_STATUS.SUCCESS && r.accepted) {
      if (signal.aborted) {
        result = { ...r, status: ITEM_STATUS.CANCELLED, accepted: undefined, message: 'cancelled before import', messageId: MESSAGE_ID.STATUS_CANCELLED, messageArgs: undefined };
      } else {
        try {
          const attachmentID = await importAccepted(r);
          result = { ...r, attachmentID, accepted: stripBytes(r.accepted) };
        } catch (e) {
          if (isReadOnlyError(e)) {
            // the library turned read-only after the pre-check (or the PDF was found before it was): say so, not "import failed"
            result = { ...r, status: ITEM_STATUS.SKIPPED, accepted: undefined, ...readOnlyMessage(e.state) };
          } else if (e && e.skipped) {
            result = { ...r, status: ITEM_STATUS.SKIPPED, accepted: undefined, message: 'already has full text', messageId: 'fulltext-plus-msg-already-has-fulltext', messageArgs: undefined };
          } else {
            logError(e);
            const error = String(e && e.message || e);
            result = { ...r, status: ITEM_STATUS.FAILED, accepted: undefined, message: 'import failed: ' + error, messageId: MESSAGE_ID.IMPORT_FAILED, messageArgs: { error } };
          }
        }
      }
    } else if (r.rejected && r.rejected.bytes && r.rejected.bytes.byteLength) {
      // bounded by count and total bytes; when full, the PDF is dropped and "Attach anyway" stays disabled
      rejectedStore.tryAdd(r.itemKey, r.rejected);
      result = { ...r, rejected: stripBytes(r.rejected) };
    }
    feedManualQueue(result);
    applyResult(result);
    return result;
  }

  // Items that need a manual download (bot check, 401/402/403) go to the persistent manual-download queue
  function feedManualQueue(result) {
    try {
      const manual = getManual();
      const snap = snaps.get(result.itemKey);
      if (!snap) return;
      if (result.status === ITEM_STATUS.SUCCESS && result.attachmentID) manual.markDone(snap.libraryID, snap.key);
      else manual.addResult(result, snap);
    } catch (e) {
      logError(e);
    }
  }

  function handleProgress(ev) {
    if (!ev || !ev.itemKey) return;
    if (ev.type === 'item-start') {
      batch.update(ev.itemKey, { status: 'running' });
    } else if (ev.type === 'attempt' && ev.attempt) {
      const row = batch.get(ev.itemKey);
      if (!row) return;
      const a = simplifyAttempt(ev.attempt, remember);
      batch.update(ev.itemKey, { attempts: [...row.attempts, a], host: a.host || row.host, source: a.sourceId || row.source });
    }
  }

  // ---- execution (also used for retries) ----------------------------------------------------------------
  async function execute(keys) {
    const controller = createCancelController();
    batch.setCancelHandler(() => controller.abort());
    // Items in a library that does not allow attaching files are answered right away: no request is sent for them
    const { writable: list, blocked } = splitByLibraryWritable(keys.map((k) => snaps.get(k)).filter(Boolean), Zotero);
    for (const { snap, state } of blocked) applyResult(readOnlyFindResult(snap.key, state));

    const limiter = createHostLimiter({
      maxConcurrent: settings.maxConcurrentRequests,
      perHostMaxConcurrent: settings.perHostMaxConcurrent,
      hostRules: settings.hostRules,
      clock,
    });
    const native = createZoteroNative({ Zotero, clock, deadlineMs: settings.requestTimeoutMs, log });
    if (!settings.useNativeTranslators) delete native.findFileOnPage;
    const deps = { http: getHttp(), pdf: getPdf(), native, clock, settings, limiter, log };

    try {
      const summary = await runFindBatch(list, deps, {
        signal: controller.signal,
        onProgress: handleProgress,
        onItemResult: (r) => handleResult(r, controller.signal),
      });
      for (const r of summary.results) {
        const row = batch.get(r.itemKey);
        // results already shown by onItemResult are final; fill in anything the pipeline resolved without it
        if (row && (row.status === 'queued' || row.status === 'running')) applyResult(r);
      }
    } catch (e) {
      logError(e);
      for (const k of keys) {
        const row = batch.get(k);
        if (row && (row.status === 'queued' || row.status === 'running')) {
          batch.update(k, { status: controller.signal.aborted ? ITEM_STATUS.CANCELLED : ITEM_STATUS.FAILED, message: String(e && e.message || e) });
        }
      }
    } finally {
      batch.finish();
    }
  }

  // ---- window callbacks --------------------------------------------------------------------------------------
  const io = {
    kind,
    manual: getManual(),
    getSnapshot: () => batch.snapshot(),
    subscribe: (fn) => batch.subscribe(fn),
    cancel: () => batch.cancel(),
    // the window passes the link as it shows it; this session still opens the original
    openURL: (url) => openExternalURL(originalLinks.get(url) || url),
    async attachRejected(key) {
      const rej = rejectedStore.get(key);
      const snap = snaps.get(key);
      if (!rej || !snap) return { ok: false, message: await l10n('fulltext-plus-msg-nothing-to-attach') };
      try {
        const attachmentID = await importer.attachPdf(snap.itemID, rej.bytes, {
          title: attachmentTitle, sourceURL: (rej.candidate && rej.candidate.url) || rej.finalURL, onlyIfNoFulltext: false,
        });
        rejectedStore.delete(key);
        batch.update(key, {
          status: ITEM_STATUS.SUCCESS, attachmentID, hasRejected: false,
          message: 'attached manually after a title mismatch', messageId: 'fulltext-plus-msg-attached-manually', messageArgs: null,
        });
        return { ok: true };
      } catch (e) {
        if (isReadOnlyError(e)) {
          const m = readOnlyMessage(e.state);
          return { ok: false, message: await l10n(m.messageId, m.messageArgs) };
        }
        logError(e);
        return { ok: false, message: String(e && e.message || e) };
      }
    },
    async retry(keys) {
      if (batch.running) return false;
      const targets = (keys || []).filter((k) => snaps.has(k));
      if (!targets.length) return false;
      for (const k of targets) {
        const old = snaps.get(k);
        const live = Zotero.Items.getByLibraryAndKey(old.libraryID, k);
        if (live && live.isRegularItem()) snaps.set(k, toSnapshot(live, { Zotero }));
        rejectedStore.delete(k);
      }
      batch.requeue(targets);
      execute(targets).then(() => announceDone());
      return true;
    },
  };
  // Follow the windows and give the batch its release hook, so the registry can drop it (and the rejected PDFs it
  // holds, up to 300 MiB) once it has finished, its windows are closed and a newer find result exists.
  io.onWindowRegistered = () => batch.windowOpened();
  io.onWindowClosed = () => batch.windowClosed();
  batch.onRelease(() => rejectedStore.clear());
  batch.io = io;
  batches.prune(); // this batch is now the last find result: the previous one may go

  function announceDone() {
    // The window shows the summary live; fall back to a toast when it was closed
    if (openWindowCount() > 0) return;
    const c = batch.snapshot().counts;
    notify('fulltext-plus-notify-title', 'fulltext-plus-notify-find-done', {
      success: c[ITEM_STATUS.SUCCESS] || 0, total: batch.snapshot().total,
    });
  }

  if (showWindow) openBatchWindow(io);
  batch.finished = execute([...snaps.keys()]).then(() => announceDone());
  return batch;
}
