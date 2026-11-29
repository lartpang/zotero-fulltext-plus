/* Fulltext Plus: citation-metadata window (DESIGN §7 item 3).
 * The window opens as soon as the menu entry is clicked: it first shows the embedded progress panel while the
 * evidence is gathered, then the suggestion list and the differences in the same window.
 * `io` (window.arguments[0]): items [{key,label,itemType}], subscribe(fn) (progress snapshots of the batch),
 * cancel(), isRunning(), subscribeResult(fn) (called once with { suggestions }; immediately when already
 * available), getDiff(id) -> rows, apply(ids) -> Promise<[{itemKey,label,ok,skipped,message,suggestionIds,
 * appliedIds,partialIds,droppedIds,conflicts}]>, openURL(url). appliedIds reached the item (partialIds: only some of
 * their changes did); droppedIds lost every change to a conflict; conflicts [{field,kept,dropped,keptValue,
 * droppedValue}] name suggestion ids. Closing the window while it is still gathering evidence cancels the task.
 * Network: networkMode ('ask'|'online'|'offline', as stored in the preferences) says whether the user has to choose
 * first. In 'ask' mode nothing has been requested yet: the window shows what an online check sends and to whom, and
 * start(mode, remember) ('online'|'offline') begins the check; with remember the choice is stored as the preference.
 * forgetNetworkChoice() puts the preference back to 'ask'. Closing the window before a choice cancels the task
 * without any request. io objects without networkMode (older ones) show no network panel.
 * Nothing is written until the user ticks suggestions and presses "Apply". */

var FTPReview = {
	io: null,
	suggestions: [],
	panel: null,
	checked: new Set(),
	applied: new Set(),
	// suggestion id -> { state: 'applied'|'partial'|'skipped', tips: string[] } after an Apply
	outcome: new Map(),
	selectedID: null,
	str: {},
	busy: false,
	resultReady: false,

	SEVERITY_IDS: {
		error: 'fulltext-plus-review-severity-error',
		warning: 'fulltext-plus-review-severity-warning',
		info: 'fulltext-plus-review-severity-info',
	},

	async init() {
		let arg = window.arguments[0];
		this.io = (arg && arg.wrappedJSObject) || arg;
		if (this.io.registerWindow) this.io.registerWindow(window);
		await document.l10n.ready;

		let ids = Object.values(this.SEVERITY_IDS).concat([
			'fulltext-plus-review-diff-field', 'fulltext-plus-review-diff-current', 'fulltext-plus-review-diff-suggested',
			'fulltext-plus-review-diff-type', 'fulltext-plus-review-diff-extra', 'fulltext-plus-review-report-only',
			'fulltext-plus-review-evidence', 'fulltext-plus-review-no-diff',
			'fulltext-plus-review-state-partial', 'fulltext-plus-review-state-skipped',
			'fulltext-plus-review-read-only-library', 'fulltext-plus-review-read-only-tag',
			'fulltext-plus-review-reveal-tip', 'fulltext-plus-review-copy',
		]);
		let values = await document.l10n.formatValues(ids.map(id => ({ id })));
		ids.forEach((id, i) => {
			this.str[id] = values[i] || id;
		});

		await FTPProgress.ready();
		this.panel = FTPProgress.mount(document.getElementById('ftp-progress-area'), {
			onCancel: () => this.io.cancel(),
			successLabelId: 'fulltext-plus-status-checked',
		});
		this.initNetwork();

		document.getElementById('ftp-select-defaults').addEventListener('click', () => {
			this.checked = new Set(this.suggestions
				.filter(s => s.defaultChecked && this.canApply(s) && !this.applied.has(s.id)).map(s => s.id));
			this.render();
		});
		document.getElementById('ftp-select-none').addEventListener('click', () => {
			this.checked.clear();
			this.render();
		});
		document.getElementById('ftp-apply').addEventListener('click', () => this.apply());
		document.getElementById('ftp-close').addEventListener('click', () => window.close());
		if (typeof window.addEventListener === 'function') window.addEventListener('keydown', ev => this.onKeyDown(ev));

		this.render();
		this.unsubscribe = this.io.subscribe(snap => {
			this.panel.render(FTPProgress.fromBatch(snap, { successLabelId: 'fulltext-plus-status-checked' }));
		});
		this.unsubscribeResult = this.io.subscribeResult(result => this.onResult(result));
	},

	/** Network panel: the choice (mode 'ask') or a one-line note about the stored mode. */
	initNetwork() {
		let mode = this.io.networkMode;
		if (mode !== 'ask' && mode !== 'online' && mode !== 'offline') return;
		let $ = id => document.getElementById(id);
		$('ftp-network').hidden = false;
		if (mode === 'ask') {
			// nothing has been requested yet; the progress panel comes back once a mode is chosen
			$('ftp-net-ask').hidden = false;
			$('ftp-progress-area').hidden = true;
			$('ftp-net-online').addEventListener('click', () => this.chooseNetwork('online'));
			$('ftp-net-offline').addEventListener('click', () => this.chooseNetwork('offline'));
		}
		else {
			this.showNetworkMode(mode, true);
		}
		$('ftp-net-change').addEventListener('click', () => {
			this.io.forgetNetworkChoice();
			$('ftp-net-mode-online').hidden = true;
			$('ftp-net-mode-offline').hidden = true;
			$('ftp-net-change').hidden = true;
			$('ftp-net-will-ask').hidden = false;
		});
	},

	chooseNetwork(mode) {
		let $ = id => document.getElementById(id);
		let remember = $('ftp-net-remember').checked;
		if (!this.io.start(mode, remember)) return;
		$('ftp-net-ask').hidden = true;
		$('ftp-progress-area').hidden = false;
		this.showNetworkMode(mode, remember);
	},

	/** One line: "This check is online / offline only"; the button that returns to "ask" only for a stored choice. */
	showNetworkMode(mode, remembered) {
		let $ = id => document.getElementById(id);
		$('ftp-net-mode').hidden = false;
		$('ftp-net-mode-online').hidden = mode !== 'online';
		$('ftp-net-mode-offline').hidden = mode !== 'offline';
		$('ftp-net-change').hidden = !remembered;
		$('ftp-net-will-ask').hidden = true;
	},

	onResult(result) {
		this.suggestions = result.suggestions;
		this.resultReady = true;
		for (let sg of this.suggestions) {
			if (sg.defaultChecked && this.canApply(sg)) this.checked.add(sg.id);
		}
		this.selectedID = this.suggestions.length ? this.suggestions[0].id : null;
		this.render();
	},

	/** A suggestion can be applied when it has an automatic fix and its item's library is not read-only. */
	canApply(sg) {
		return sg.actionable !== false && !sg.readOnly;
	},

	destroy() {
		if (this.unsubscribe) this.unsubscribe();
		if (this.unsubscribeResult) this.unsubscribeResult();
		// closing the window while evidence is still being gathered cancels the task
		if (this.io && this.io.isRunning && this.io.isRunning()) this.io.cancel();
		if (this.io && this.io.windowClosed) this.io.windowClosed(window);
	},

	el(tag, text, cls) {
		let e = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
		if (text !== undefined && text !== null) e.textContent = text;
		if (cls) e.className = cls;
		return e;
	},

	render() {
		let tbody = document.getElementById('ftp-sugg-rows');
		tbody.replaceChildren();
		let byItem = new Map();
		for (let sg of this.suggestions) {
			if (!byItem.has(sg.itemKey)) byItem.set(sg.itemKey, []);
			byItem.get(sg.itemKey).push(sg);
		}
		for (let item of this.io.items) {
			let list = byItem.get(item.key);
			if (!list) continue;
			tbody.appendChild(this.groupRow(item));
			for (let sg of list) tbody.appendChild(this.suggestionRow(sg));
		}
		this.renderDetail();
		this.updateSummary();
	},

	/**
	 * Header row of one item: the title first (truncated with an ellipsis), then "— author (year)".
	 * Hovering shows the full title; clicking selects the item in the main Zotero window.
	 */
	groupRow(item) {
		let group = this.el('tr', undefined, 'ftp-group');
		let td = this.el('td');
		td.colSpan = 4;
		let line = this.el('div', undefined, 'ftp-group-line');
		let title = item.title || item.label || '';
		line.appendChild(this.el('span', title, 'ftp-group-title'));
		if (item.byline) line.appendChild(this.el('span', ' — ' + item.byline, 'ftp-group-byline'));
		td.appendChild(line);
		td.title = [title, item.byline, this.str['fulltext-plus-review-reveal-tip']].filter(Boolean).join('\n');
		group.appendChild(td);
		if (this.io.revealItem) {
			group.dataset.reveal = 'true';
			group.addEventListener('click', () => {
				Promise.resolve(this.io.revealItem(item.key)).catch(() => {});
			});
		}
		return group;
	},

	/** Plain-text version of the detail panel, for the "Copy" button. */
	detailText(sg) {
		let lines = [sg.summary, sg.message];
		let rows = [];
		try {
			rows = this.io.getDiff(sg.id) || [];
		}
		catch (e) {
			rows = [];
		}
		if (rows.length) {
			lines.push('');
			lines.push([this.str['fulltext-plus-review-diff-field'], this.str['fulltext-plus-review-diff-current'],
				this.str['fulltext-plus-review-diff-suggested']].join('\t'));
			for (let r of rows) {
				let label = r.kind === 'type' ? this.str['fulltext-plus-review-diff-type']
					: r.kind === 'extra' ? this.str['fulltext-plus-review-diff-extra'] : r.field;
				lines.push([label, r.before, r.after].map(v => String(v === null || v === undefined ? '' : v).replace(/[\t\r\n]+/g, ' ')).join('\t'));
			}
		}
		if (sg.evidence && sg.evidence.length) {
			lines.push('');
			lines.push(this.str['fulltext-plus-review-evidence']);
			for (let ev of sg.evidence) lines.push(ev.source + ': ' + ev.note + (ev.url ? ' ' + ev.url : ''));
		}
		return lines.join('\n');
	},

	/** Accel+C copies the text selected in the window (the detail panel is selectable). */
	onKeyDown(ev) {
		let accel = /Mac/i.test(navigator.platform) ? ev.metaKey : ev.ctrlKey;
		if (!accel || String(ev.key).toLowerCase() !== 'c') return;
		let sel = window.getSelection ? String(window.getSelection()) : '';
		if (!sel || !this.io.copyText) return;
		this.io.copyText(sel);
		ev.preventDefault();
	},

	suggestionRow(sg) {
		let tr = this.el('tr');
		tr.dataset.selected = String(sg.id === this.selectedID);
		let done = this.applied.has(sg.id);
		let tdCheck = this.el('td', undefined, 'ftp-check');
		let box = this.el('input');
		box.type = 'checkbox';
		box.checked = this.checked.has(sg.id) || done;
		box.disabled = done || !this.canApply(sg) || this.busy;
		box.checked = box.checked && !sg.readOnly;
		box.addEventListener('click', (ev) => {
			ev.stopPropagation();
			if (box.checked) this.checked.add(sg.id);
			else this.checked.delete(sg.id);
			this.updateSummary();
		});
		tdCheck.appendChild(box);
		tr.appendChild(tdCheck);
		tr.appendChild(this.el('td', this.str[this.SEVERITY_IDS[sg.severity]] || sg.severity, 'ftp-sev-' + sg.severity));
		let summary = this.el('td', sg.summary);
		summary.title = sg.summary;
		let out = this.outcome.get(sg.id);
		if (out && out.state === 'skipped') {
			// every change of this suggestion lost to a conflict: nothing was written
			summary.textContent = '\u26a0 ' + sg.summary + ' (' + this.str['fulltext-plus-review-state-skipped'] + ')';
			summary.className = 'ftp-state-skipped';
			summary.title = out.tips.join('\n') || sg.summary;
		}
		else if (out && out.state === 'partial') {
			summary.textContent = '\u25d0 ' + sg.summary + ' (' + this.str['fulltext-plus-review-state-partial'] + ')';
			summary.className = 'ftp-state-partial';
			summary.title = out.tips.join('\n') || sg.summary;
		}
		else if (done) summary.textContent = '\u2713 ' + sg.summary;
		else if (sg.readOnly) {
			// the item's library is read-only: shown without a tick box, the hover text names the reason
			summary.textContent = sg.summary + ' (' + this.str['fulltext-plus-review-read-only-tag'] + ')';
			summary.className = 'ftp-muted';
			summary.title = this.str['fulltext-plus-review-read-only-library'];
		}
		tr.appendChild(summary);
		tr.appendChild(this.el('td', Math.round(sg.confidence * 100) + '%', 'ftp-num'));
		tr.addEventListener('click', () => {
			this.selectedID = sg.id;
			this.render();
		});
		return tr;
	},

	updateSummary() {
		let actionable = this.suggestions.filter(s => this.canApply(s)).length;
		let selected = [...this.checked].filter(id => !this.applied.has(id)).length;
		document.getElementById('ftp-summary').hidden = !this.resultReady;
		document.l10n.setAttributes(document.getElementById('ftp-summary'), 'fulltext-plus-review-summary', {
			total: this.suggestions.length, actionable, selected,
		});
		document.getElementById('ftp-apply').disabled = this.busy || selected === 0;
	},

	renderDetail() {
		let box = document.getElementById('ftp-sugg-detail');
		box.replaceChildren();
		let sg = this.suggestions.find(s => s.id === this.selectedID);
		if (!sg) return;
		let head = this.el('div', undefined, 'ftp-detail-head');
		head.appendChild(this.el('h3', sg.summary));
		if (this.io.copyText) {
			let copy = this.el('button', this.str['fulltext-plus-review-copy'], 'ftp-detail-copy');
			copy.addEventListener('click', () => this.io.copyText(this.detailText(sg)));
			head.appendChild(copy);
		}
		box.appendChild(head);
		box.appendChild(this.el('div', sg.message));
		if (sg.readOnly) {
			box.appendChild(this.el('div', this.str['fulltext-plus-review-read-only-library'], 'ftp-state-skipped'));
		}
		else if (sg.actionable === false) {
			box.appendChild(this.el('div', this.str['fulltext-plus-review-report-only'], 'ftp-muted'));
		}
		let out = this.outcome.get(sg.id);
		if (out && out.state !== 'applied') {
			let stateID = out.state === 'skipped' ? 'fulltext-plus-review-state-skipped' : 'fulltext-plus-review-state-partial';
			box.appendChild(this.el('div', this.str[stateID], 'ftp-state-' + out.state));
			for (let tip of out.tips) box.appendChild(this.el('div', tip, 'ftp-muted'));
		}

		let rows = [];
		try {
			rows = this.io.getDiff(sg.id) || [];
		}
		catch (e) {
			rows = [];
		}
		if (rows.length) {
			let table = this.el('table', undefined, 'ftp-diff');
			let head = this.el('tr');
			for (let id of ['fulltext-plus-review-diff-field', 'fulltext-plus-review-diff-current', 'fulltext-plus-review-diff-suggested']) {
				head.appendChild(this.el('th', this.str[id]));
			}
			table.appendChild(head);
			for (let r of rows) {
				let tr = this.el('tr');
				tr.dataset.kind = r.kind;
				let label = r.field;
				if (r.kind === 'type') label = this.str['fulltext-plus-review-diff-type'];
				else if (r.kind === 'extra') label = this.str['fulltext-plus-review-diff-extra'];
				tr.appendChild(this.el('td', label));
				tr.appendChild(this.el('td', r.before, 'ftp-before'));
				tr.appendChild(this.el('td', r.after, 'ftp-after'));
				table.appendChild(tr);
			}
			box.appendChild(table);
		}
		else {
			box.appendChild(this.el('div', this.str['fulltext-plus-review-no-diff'], 'ftp-muted'));
		}

		if (sg.evidence && sg.evidence.length) {
			box.appendChild(this.el('h3', this.str['fulltext-plus-review-evidence']));
			for (let ev of sg.evidence) {
				let line = this.el('div');
				line.appendChild(document.createTextNode(ev.source + ': ' + ev.note + ' '));
				if (ev.url && /^https?:\/\//i.test(ev.url)) {
					let b = this.el('button', ev.url, 'ftp-link ftp-url');
					b.addEventListener('click', () => this.io.openURL(ev.url));
					line.appendChild(b);
				}
				box.appendChild(line);
			}
		}
	},

	/* Hover text for a suggestion that lost some or all of its changes: which suggestion was kept and with which value. */
	async conflictTips(id, conflicts) {
		let tips = [];
		for (let c of conflicts) {
			if (c.dropped !== id) continue;
			let field = c.field === 'itemType' ? this.str['fulltext-plus-review-diff-type'] : c.field;
			let kept = this.suggestions.find(s => s.id === c.kept);
			let tip;
			if (c.kept) {
				tip = await document.l10n.formatValue('fulltext-plus-review-conflict-tip', {
					field, kept: kept ? kept.summary : c.kept, keptValue: c.keptValue, droppedValue: c.droppedValue,
				});
			}
			else {
				tip = await document.l10n.formatValue('fulltext-plus-review-conflict-tip-invalid', {
					field, droppedValue: c.droppedValue,
				});
			}
			if (tip) tips.push(tip);
		}
		return tips;
	},

	async l10nText(id, args) {
		try {
			return (await document.l10n.formatValue(id, args)) || id;
		}
		catch (e) {
			return id;
		}
	},

	async apply() {
		let ids = [...this.checked].filter(id => !this.applied.has(id));
		if (!ids.length || this.busy) return;
		this.busy = true;
		this.render();
		let out = document.getElementById('ftp-result');
		out.replaceChildren();
		let results;
		try {
			results = await this.io.apply(ids);
		}
		catch (e) {
			results = [{ itemKey: '', label: '', ok: false, skipped: [], message: String(e && e.message || e), suggestionIds: [] }];
		}
		let okCount = 0;
		for (let r of results) {
			if (r.ok) {
				okCount++;
				// Only suggestions that reached the item count as applied; older io objects without the split
				// fall back to "all selected were applied"
				let appliedIds = r.appliedIds || r.suggestionIds;
				let partial = new Set(r.partialIds || []);
				let dropped = new Set(r.droppedIds || []);
				let conflicts = r.conflicts || [];
				for (let id of appliedIds) {
					this.applied.add(id);
					this.checked.delete(id);
					this.outcome.set(id, partial.has(id)
						? { state: 'partial', tips: await this.conflictTips(id, conflicts) }
						: { state: 'applied', tips: [] });
				}
				for (let id of dropped) {
					this.checked.delete(id);
					this.outcome.set(id, { state: 'skipped', tips: await this.conflictTips(id, conflicts) });
				}
			}
		}
		let head = this.el('div');
		document.l10n.setAttributes(head, 'fulltext-plus-review-result', { ok: okCount, failed: results.length - okCount });
		out.appendChild(head);
		for (let r of results) {
			let detail = [...(r.skipped || [])];
			if (r.messageId) detail.push(await this.l10nText(r.messageId, r.messageArgs));
			else if (r.message) detail.push(r.message);
			if (r.ok && !detail.length) continue;
			let line = this.el('div', r.label + (detail.length ? ' \u2014 ' + detail.join('; ') : ''), r.ok ? 'ftp-result-ok' : 'ftp-result-bad');
			out.appendChild(line);
		}
		this.busy = false;
		this.render();
	},
};
