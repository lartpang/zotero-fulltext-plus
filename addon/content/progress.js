/* Fulltext Plus: progress panel shared by the three plugin windows (find full text, check citation
 * metadata, attach PDFs from a folder).
 *
 * Each window contains an empty <html:div id="ftp-progress-area"/> and loads this script before its own.
 * FTPProgress.mount(container, options) builds the panel inside it:
 *   phase text   (Fluent message, e.g. "Querying evidence 3/20")
 *   progress bar + Cancel button
 *   status chips (optional; clickable when options.onChip is given)
 * and collapses to a one-line summary when the task is over and the state carries a summaryId.
 *
 * panel.render(state), state = {
 *   running, cancelled,
 *   phaseId, phaseArgs,            Fluent message for the current phase
 *   done, total,                   bar value; without a total the bar is indeterminate while running
 *   counts,                        { status: n } for the chips
 *   activeChip,                    status of the highlighted chip
 *   successLabelId,                Fluent id for the 'success' chip (default: "Attached")
 *   summaryId, summaryArgs,        shown (collapsed) once running is false
 * }
 * FTPProgress.fromBatch(snapshot) converts a batchState snapshot (src/zotero/batchState.mjs) into such a state. */

var FTPProgress = {
	STATUS_IDS: {
		queued: 'fulltext-plus-status-queued',
		running: 'fulltext-plus-status-running',
		success: 'fulltext-plus-status-success',
		none: 'fulltext-plus-status-none',
		timeout: 'fulltext-plus-status-timeout',
		'needs-manual': 'fulltext-plus-status-needs-manual',
		mismatch: 'fulltext-plus-status-mismatch',
		failed: 'fulltext-plus-status-failed',
		skipped: 'fulltext-plus-status-skipped',
		cancelled: 'fulltext-plus-status-cancelled',
	},
	CHECKED_ID: 'fulltext-plus-status-checked',
	CHIP_ORDER: ['running', 'queued', 'success', 'needs-manual', 'mismatch', 'timeout', 'failed', 'none', 'skipped', 'cancelled'],
	str: null,

	/** Load the chip labels once; call after document.l10n.ready. */
	async ready() {
		if (this.str) return;
		await document.l10n.ready;
		let ids = [this.CHECKED_ID, ...Object.values(this.STATUS_IDS)];
		let values = await document.l10n.formatValues(ids.map(id => ({ id })));
		this.str = {};
		ids.forEach((id, i) => {
			this.str[id] = values[i] || id;
		});
	},

	/** Convert a batchState snapshot into a panel state. */
	fromBatch(snap, extra = {}) {
		let meta = snap.meta || {};
		let hasTotal = typeof meta.total === 'number';
		return {
			running: snap.isRunning,
			cancelled: snap.cancelled,
			phaseId: meta.phaseId,
			phaseArgs: meta.phaseArgs,
			done: hasTotal ? meta.done : snap.finished,
			total: hasTotal ? meta.total : snap.total,
			counts: snap.counts,
			summaryId: snap.isRunning ? undefined : meta.summaryId,
			summaryArgs: meta.summaryArgs,
			...extra,
		};
	},

	/**
	 * @param {Element} container
	 * @param {{ onCancel?: Function, onChip?: Function, chips?: boolean, successLabelId?: string }} [options]
	 */
	mount(container, options = {}) {
		const NS = 'http://www.w3.org/1999/xhtml';
		let make = (tag, cls) => {
			let e = document.createElementNS(NS, tag);
			if (cls) e.className = cls;
			return e;
		};
		let root = make('div', 'ftp-progress');
		let phase = make('div', 'ftp-progress-phase');
		let barRow = make('div', 'ftp-progress-bar-row');
		let bar = make('progress');
		bar.max = 1;
		let cancel = make('button', 'ftp-progress-cancel');
		document.l10n.setAttributes(cancel, 'fulltext-plus-progress-cancel');
		cancel.addEventListener('click', () => {
			if (options.onCancel) options.onCancel();
		});
		barRow.append(bar, cancel);
		let chips = make('div', 'ftp-counts');
		root.append(phase, barRow, chips);
		container.replaceChildren(root);

		let self = this;
		return {
			root,
			render(state) {
				let collapsed = !state.running && !!state.summaryId;
				root.dataset.collapsed = String(collapsed);

				let textId = collapsed ? state.summaryId : state.phaseId;
				let textArgs = collapsed ? state.summaryArgs : state.phaseArgs;
				if (textId) document.l10n.setAttributes(phase, textId, textArgs || undefined);
				else {
					// drop the old message id too, or a later retranslation would bring the stale text back
					phase.removeAttribute('data-l10n-id');
					phase.removeAttribute('data-l10n-args');
					phase.textContent = '';
				}
				phase.hidden = !textId;

				barRow.hidden = collapsed;
				if (typeof state.total === 'number' && state.total > 0) {
					bar.max = state.total;
					bar.value = Math.min(state.done || 0, state.total);
				}
				else if (state.running) {
					bar.removeAttribute('value'); // indeterminate
				}
				else {
					bar.max = 1;
					bar.value = 1;
				}
				cancel.disabled = !state.running || !!state.cancelled;

				chips.replaceChildren();
				chips.hidden = collapsed || options.chips === false;
				if (!chips.hidden && state.counts && self.str) {
					for (let st of self.CHIP_ORDER) {
						let n = state.counts[st] || 0;
						if (!n) continue;
						let chip = make('span', 'ftp-chip ftp-st-' + st);
						chip.dataset.active = String(state.activeChip === st);
						let successId = state.successLabelId || options.successLabelId;
						let label = st === 'success' && successId
							? self.str[successId] || successId
							: self.str[self.STATUS_IDS[st]];
						chip.textContent = label + ' ' + n;
						if (options.onChip) chip.addEventListener('click', () => options.onChip(st));
						chips.appendChild(chip);
					}
				}
			},
		};
	},
};
