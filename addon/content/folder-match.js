/* Fulltext Plus: folder match window (DESIGN §7 item 4).
 * The window opens as soon as the folder has been chosen. The embedded progress panel shows "Reading PDF n/N";
 * when reading is done the match table appears in the same window, and attaching reports its progress in the
 * same panel and in each row's status column.
 * `io` (window.arguments[0]): folder, items [{key,label,hasPdf}], subscribe(fn) (progress snapshots), cancel(),
 * isRunning(), subscribeResult(fn) (called once with { matches: [FolderMatch + fileName,totalPages] }),
 * apply(selections, onEach) -> Promise<[{path,itemKey,kind,startIndex,endIndex,ok,message}]> (onEach(i, result)
 * is called after every file), cancelApply(), openURL(url). Closing the window cancels reading or attaching.
 * Source files are never modified: attaching copies them (or cuts a slice from an in-memory copy). */

var FTPFolder = {
	io: null,
	str: {},
	model: [],
	busy: false,
	resultReady: false,
	cancelRequested: false,
	panel: null,

	STATUS_IDS: {
		matched: 'fulltext-plus-fstatus-matched',
		ambiguous: 'fulltext-plus-fstatus-ambiguous',
		unmatched: 'fulltext-plus-fstatus-unmatched',
		'item-has-pdf': 'fulltext-plus-fstatus-item-has-pdf',
		volume: 'fulltext-plus-fstatus-volume',
	},
	METHOD_IDS: {
		'doi-in-text': 'fulltext-plus-method-doi-in-text',
		'arxiv-in-text': 'fulltext-plus-method-arxiv-in-text',
		'first-page-title': 'fulltext-plus-method-first-page-title',
		'pdf-metadata-title': 'fulltext-plus-method-pdf-metadata-title',
		filename: 'fulltext-plus-method-filename',
		'pages-field': 'fulltext-plus-vmethod-pages-field',
		'next-title': 'fulltext-plus-vmethod-next-title',
		'printed-page-numbers': 'fulltext-plus-vmethod-printed-page-numbers',
		'fixed-cap': 'fulltext-plus-vmethod-fixed-cap',
	},

	async init() {
		let arg = window.arguments[0];
		this.io = (arg && arg.wrappedJSObject) || arg;
		if (this.io.registerWindow) this.io.registerWindow(window);
		await document.l10n.ready;

		let ids = [
			...Object.values(this.STATUS_IDS), ...Object.values(this.METHOD_IDS),
			'fulltext-plus-folder-no-item', 'fulltext-plus-folder-pages-to',
			'fulltext-plus-status-success', 'fulltext-plus-status-failed',
			'fulltext-plus-folder-read-only-tag',
		];
		let values = await document.l10n.formatValues(ids.map(id => ({ id })));
		ids.forEach((id, i) => {
			this.str[id] = values[i] || id;
		});

		this.itemByKey = new Map(this.io.items.map(i => [i.key, i]));

		await FTPProgress.ready();
		this.panel = FTPProgress.mount(document.getElementById('ftp-progress-area'), {
			onCancel: () => {
				if (this.busy) {
					this.cancelRequested = true;
					this.io.cancelApply();
					this.renderAttachProgress(null);
				}
				else {
					this.io.cancel();
				}
			},
		});

		document.getElementById('ftp-select-matched').addEventListener('click', () => {
			for (let e of this.model) this.setDefaultChecked(e);
			this.render();
		});
		document.getElementById('ftp-select-none').addEventListener('click', () => {
			for (let e of this.model) {
				e.checked = false;
				for (let s of e.segments) s.checked = false;
			}
			this.render();
		});
		document.getElementById('ftp-attach').addEventListener('click', () => this.attach());
		document.getElementById('ftp-close').addEventListener('click', () => window.close());
		this.render();
		this.unsubscribe = this.io.subscribe((snap) => {
			if (!this.busy) this.panel.render(FTPProgress.fromBatch(snap, { successLabelId: 'fulltext-plus-status-checked' }));
		});
		this.unsubscribeResult = this.io.subscribeResult((result) => {
			this.model = result.matches.map(m => this.makeEntry(m));
			this.resultReady = true;
			this.render();
		});
	},

	destroy() {
		if (this.unsubscribe) this.unsubscribe();
		if (this.unsubscribeResult) this.unsubscribeResult();
		// closing the window cancels reading the folder or attaching the remaining files
		if (this.io && this.io.isRunning && this.io.isRunning()) this.io.cancel();
		if (this.busy && this.io && this.io.cancelApply) this.io.cancelApply();
		if (this.io && this.io.windowClosed) this.io.windowClosed(window);
	},

	makeEntry(m) {
		let entry = {
			path: m.path, fileName: m.fileName, totalPages: m.totalPages, status: m.status,
			itemKey: m.itemKey, score: m.score, method: m.method,
			alternatives: m.alternatives || [], message: m.message || '',
			checked: false, done: false, segments: [], reason: '',
		};
		if (m.status === 'volume' && m.volume) {
			entry.reason = m.volume.reason || '';
			entry.segments = (m.volume.segments || []).map(s => ({
				itemKey: s.itemKey, start: s.startIndex + 1, end: s.endIndex + 1,
				score: s.score, method: s.method, checked: true, done: false,
			}));
		}
		this.setDefaultChecked(entry);
		return entry;
	},

	/** The item's library does not accept new files (read-only group, or files locked): never ticked, never attached. */
	isReadOnly(key) {
		let item = key ? this.itemByKey.get(key) : null;
		return !!(item && item.readOnly);
	},

	setDefaultChecked(e) {
		e.checked = e.status === 'matched' && !!e.itemKey && !this.isReadOnly(e.itemKey);
		for (let s of e.segments) s.checked = !this.isReadOnly(s.itemKey);
	},

	el(tag, text, cls) {
		let e = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
		if (text !== undefined && text !== null) e.textContent = text;
		if (cls) e.className = cls;
		return e;
	},

	itemSelect(currentKey, preferred, onChange, disabled) {
		let select = this.el('select', undefined, 'ftp-select');
		select.disabled = disabled;
		let seen = new Set();
		let add = (key, label) => {
			if (this.isReadOnly(key)) label += ' • ' + this.str['fulltext-plus-folder-read-only-tag'];
			let o = this.el('option', label);
			o.value = key;
			o.selected = key === currentKey;
			select.appendChild(o);
		};
		add('', this.str['fulltext-plus-folder-no-item']);
		for (let key of preferred) {
			if (!key || seen.has(key) || !this.itemByKey.has(key)) continue;
			seen.add(key);
			add(key, this.itemByKey.get(key).label);
		}
		if (preferred.length) {
			let sep = this.el('option', '\u2500\u2500\u2500\u2500');
			sep.disabled = true;
			select.appendChild(sep);
		}
		for (let item of this.io.items) {
			if (seen.has(item.key)) continue;
			add(item.key, item.label + (item.hasPdf ? ' \u2022 PDF' : ''));
		}
		select.addEventListener('change', () => onChange(select.value || null));
		return select;
	},

	render() {
		let tbody = document.getElementById('ftp-match-rows');
		tbody.replaceChildren();
		for (let e of this.model) {
			tbody.appendChild(this.fileRow(e));
			for (let seg of e.segments) tbody.appendChild(this.segmentRow(e, seg));
		}
		this.updateSummary();
	},

	fileRow(e) {
		let tr = this.el('tr');
		let tdCheck = this.el('td', undefined, 'ftp-check');
		if (e.status !== 'volume') {
			let box = this.el('input');
			box.type = 'checkbox';
			let readOnly = this.isReadOnly(e.itemKey);
			box.checked = (e.checked && !readOnly) || e.done;
			box.disabled = e.done || !e.itemKey || readOnly || this.busy;
			box.addEventListener('click', () => {
				e.checked = box.checked;
				this.updateSummary();
			});
			tdCheck.appendChild(box);
		}
		tr.appendChild(tdCheck);
		let name = this.el('td', e.fileName);
		name.title = e.path;
		tr.appendChild(name);
		tr.appendChild(this.statusCell(e));

		let tdItem = this.el('td');
		if (e.status === 'volume') {
			let info = this.el('span');
			document.l10n.setAttributes(info, 'fulltext-plus-folder-volume-pages', { pages: e.totalPages });
			tdItem.appendChild(info);
			if (e.reason) tdItem.appendChild(document.createTextNode(' \u00b7 ' + e.reason));
			tdItem.className = 'ftp-muted';
		}
		else {
			let preferred = [e.itemKey, ...e.alternatives.map(a => a.itemKey)];
			tdItem.appendChild(this.itemSelect(e.itemKey, preferred, (key) => {
				e.itemKey = key;
				e.checked = !!key && e.status === 'matched' && !this.isReadOnly(key);
				this.render();
			}, e.done));
		}
		tr.appendChild(tdItem);
		tr.appendChild(this.el('td', e.status === 'volume' ? '' : Math.round((e.score || 0) * 100) + '%', 'ftp-num'));
		tr.appendChild(this.el('td', e.method ? (this.str[this.METHOD_IDS[e.method]] || e.method) : '', 'ftp-muted'));
		return tr;
	},

	/** Match status, replaced by the attach result ("Attached" / "Failed") once the row has been processed. */
	statusCell(entry, fallbackStatus) {
		let st = this.el('td', undefined, 'ftp-st');
		if (entry.result) {
			let ok = entry.result === 'success';
			st.textContent = this.str[ok ? 'fulltext-plus-status-success' : 'fulltext-plus-status-failed'];
			st.classList.add(ok ? 'ftp-st-success' : 'ftp-st-failed');
			if (entry.resultMessage) st.title = entry.resultMessage;
			return st;
		}
		let status = fallbackStatus || entry.status;
		st.textContent = this.str[this.STATUS_IDS[status]] || status;
		if (this.isReadOnly(entry.itemKey)) {
			// matched to an item of a read-only library: flagged, not selectable
			st.textContent += ' · ' + this.str['fulltext-plus-folder-read-only-tag'];
			st.classList.add('ftp-st-needs-manual');
		}
		else if (status === 'matched') st.classList.add('ftp-st-success');
		else if (status === 'ambiguous' || status === 'item-has-pdf') st.classList.add('ftp-st-needs-manual');
		else if (status === 'unmatched') st.classList.add('ftp-st-none');
		return st;
	},

	segmentRow(e, seg) {
		let tr = this.el('tr');
		let tdCheck = this.el('td', undefined, 'ftp-check');
		let box = this.el('input');
		box.type = 'checkbox';
		let readOnly = this.isReadOnly(seg.itemKey);
		box.checked = (seg.checked && !readOnly) || seg.done;
		box.disabled = seg.done || !seg.itemKey || readOnly || this.busy;
		box.addEventListener('click', () => {
			seg.checked = box.checked;
			this.updateSummary();
		});
		tdCheck.appendChild(box);
		tr.appendChild(tdCheck);
		tr.appendChild(this.el('td', '\u2514', 'ftp-muted'));
		tr.appendChild(seg.result ? this.statusCell(seg) : this.el('td', this.str['fulltext-plus-fstatus-volume'], 'ftp-muted'));

		let tdItem = this.el('td');
		tdItem.appendChild(this.itemSelect(seg.itemKey, [seg.itemKey], (key) => {
			seg.itemKey = key;
			if (this.isReadOnly(key)) seg.checked = false;
			this.render();
		}, seg.done));
		tdItem.appendChild(document.createTextNode(' '));
		let mkPage = (value, onChange) => {
			let input = this.el('input', undefined, 'ftp-pages');
			input.type = 'number';
			input.min = '1';
			input.max = String(e.totalPages || 9999);
			input.value = String(value);
			input.disabled = seg.done;
			input.addEventListener('change', () => {
				let v = Math.min(Math.max(parseInt(input.value, 10) || 1, 1), e.totalPages || 9999);
				input.value = String(v);
				onChange(v);
			});
			return input;
		};
		tdItem.appendChild(mkPage(seg.start, v => { seg.start = v; }));
		tdItem.appendChild(document.createTextNode(' ' + this.str['fulltext-plus-folder-pages-to'] + ' '));
		tdItem.appendChild(mkPage(seg.end, v => { seg.end = v; }));
		tr.appendChild(tdItem);
		tr.appendChild(this.el('td', Math.round((seg.score || 0) * 100) + '%', 'ftp-num'));
		tr.appendChild(this.el('td', this.str[this.METHOD_IDS[seg.method]] || seg.method || '', 'ftp-muted'));
		return tr;
	},

	selections() {
		let out = [];
		for (let e of this.model) {
			if (e.status !== 'volume' && e.checked && e.itemKey && !e.done && !this.isReadOnly(e.itemKey)) {
				out.push({ ref: e, path: e.path, itemKey: e.itemKey, kind: 'file' });
			}
			for (let s of e.segments) {
				if (s.checked && s.itemKey && !s.done && s.end >= s.start && !this.isReadOnly(s.itemKey)) {
					out.push({ ref: s, path: e.path, itemKey: s.itemKey, kind: 'slice', startIndex: s.start - 1, endIndex: s.end - 1 });
				}
			}
		}
		return out;
	},

	updateSummary() {
		let n = this.selections().length;
		let summary = document.getElementById('ftp-folder-summary');
		summary.hidden = !this.resultReady;
		document.l10n.setAttributes(summary, 'fulltext-plus-folder-summary', {
			folder: this.io.folder, files: this.model.length, selected: n,
		});
		document.getElementById('ftp-attach').disabled = this.busy || n === 0;
	},

	/** Panel state while attaching; `finalState` is null while running. */
	renderAttachProgress(counts) {
		if (counts) this.attachCounts = counts;
		if (!this.attachCounts) return;
		let { ok, failed, total, running } = this.attachCounts;
		let done = ok + failed;
		let state = {
			running, cancelled: this.cancelRequested,
			phaseId: 'fulltext-plus-phase-attaching', phaseArgs: { done, total },
			done, total, counts: { success: ok, failed },
			successLabelId: 'fulltext-plus-status-success',
		};
		if (!running) {
			state.summaryId = this.cancelRequested ? 'fulltext-plus-summary-folder-attach-cancelled' : 'fulltext-plus-summary-folder-attach';
			state.summaryArgs = { ok, failed, remaining: total - done };
		}
		this.panel.render(state);
	},

	async attach() {
		let sels = this.selections();
		if (!sels.length || this.busy) return;
		this.busy = true;
		this.cancelRequested = false;
		this.attachCounts = { ok: 0, failed: 0, total: sels.length, running: true };
		this.renderAttachProgress();
		this.render();
		let out = document.getElementById('ftp-result');
		out.replaceChildren();
		let results;
		try {
			results = await this.io.apply(sels.map(s => ({
				path: s.path, itemKey: s.itemKey, kind: s.kind, startIndex: s.startIndex, endIndex: s.endIndex,
			})), (i, r) => {
				let ref = sels[i].ref;
				ref.result = r.ok ? 'success' : 'failed';
				ref.resultMessage = r.message || '';
				if (r.ok) ref.done = true;
				else {
					let item = this.itemByKey.get(r.itemKey);
					out.appendChild(this.el('div', (item ? item.label : r.itemKey) + ' \u2014 ' + r.message, 'ftp-result-bad'));
				}
				this.attachCounts.ok += r.ok ? 1 : 0;
				this.attachCounts.failed += r.ok ? 0 : 1;
				this.renderAttachProgress();
				this.render();
			});
		}
		catch (e) {
			out.appendChild(this.el('div', String(e && e.message || e), 'ftp-result-bad'));
		}
		this.busy = false;
		this.attachCounts.running = false;
		this.renderAttachProgress();
		this.render();
	},
};
