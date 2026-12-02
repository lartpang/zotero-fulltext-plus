/* Fulltext Plus: "Manual downloads" view of the find-full-text window.
 *
 * Lists the items the plugin could not fetch (bot check, paywall): open the landing page in the default browser,
 * download the PDF there, and the plugin picks it up from the download folder (or drop the file on a row).
 * All logic lives in the controller `io.manual` (src/zotero/manualQueue.mjs); this script only draws its state and
 * runs the polling timer, and only while the view is visible and something is still waiting.
 *
 * state = { entries: [{ key, title, url, status, opened, pending: { fileName, candidates: [{key,label,score}] } }],
 *           unclaimed: [{ path, fileName, messageId, messageArgs, message }], waiting, pendingCount, watching,
 *           downloadDir, claimMode, pollIntervalMs, openBatchSize } */

var FTPManual = {
	manual: null,
	state: null,
	visible: false,
	timer: null,
	polling: false,
	timerInterval: null,
	starting: false,
	onState: null,
	str: {},

	STATUS_IDS: {
		waiting: 'fulltext-plus-manual-status-waiting',
		attached: 'fulltext-plus-manual-status-attached',
		pending: 'fulltext-plus-manual-status-pending',
		skipped: 'fulltext-plus-manual-status-skipped',
		'read-only': 'fulltext-plus-manual-status-read-only',
	},

	async init(manual, options = {}) {
		this.manual = manual;
		this.onState = options.onState || null;
		let ids = [...Object.values(this.STATUS_IDS), 'fulltext-plus-manual-no-landing', 'fulltext-plus-manual-not-pdf'];
		let values = await document.l10n.formatValues(ids.map(id => ({ id })));
		ids.forEach((id, i) => {
			this.str[id] = values[i] || id;
		});
		this.view = document.getElementById('ftp-manual-view');
		document.getElementById('ftp-manual-open-next').addEventListener('click', () => this.manual.openNext());
		document.getElementById('ftp-manual-scan').addEventListener('click', () => this.manual.scanRecent());
		this.unsubscribe = this.manual.subscribe((state) => {
			this.state = state;
			if (this.onState) this.onState(state);
			if (this.visible) {
				this.render();
				this.syncWatching();
			}
		});
	},

	destroy() {
		this.visible = false;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		if (this.unsubscribe) this.unsubscribe();
		// the snapshot of the download folder is only kept while a window can use it
		if (this.manual) this.manual.stopWatching();
	},

	show() {
		this.visible = true;
		this.view.hidden = false;
		this.manual.refresh();
		this.render();
		this.syncWatching();
	},

	hide() {
		this.visible = false;
		this.view.hidden = true;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
	},

	el(tag, text, cls) {
		let e = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
		if (text !== undefined && text !== null) e.textContent = text;
		if (cls) e.className = cls;
		return e;
	},

	button(id, args, onClick, cls) {
		let b = this.el('button', undefined, cls);
		document.l10n.setAttributes(b, id, args);
		b.addEventListener('click', onClick);
		return b;
	},

	/* ---- polling: only while the view is visible and an item is waiting ----------------------------------------- */

	activeCount() {
		return this.state ? this.state.waiting + this.state.pendingCount : 0;
	},

	syncWatching() {
		if (!this.visible || !this.state || !this.activeCount()) {
			if (this.timer !== null) window.clearTimeout(this.timer);
			this.timer = null;
			return;
		}
		if (!this.state.watching) {
			if (!this.starting) {
				this.starting = true;
				this.manual.startWatching().finally(() => {
					this.starting = false;
				});
			}
			return;
		}
		// a changed polling interval (preference) applies to the next round
		if (this.timer !== null && this.timerInterval !== this.state.pollIntervalMs) {
			window.clearTimeout(this.timer);
			this.timer = null;
		}
		if (this.timer === null && !this.polling) {
			this.timerInterval = this.state.pollIntervalMs;
			this.timer = window.setTimeout(async () => {
				this.timer = null;
				if (!this.visible) return;
				this.polling = true;
				try {
					await this.manual.poll();
				}
				finally {
					this.polling = false;
				}
				this.syncWatching();
			}, this.state.pollIntervalMs);
		}
	},

	/* ---- drawing -------------------------------------------------------------------------------------------------- */

	render() {
		let s = this.state;
		if (!s) return;
		let nextBtn = document.getElementById('ftp-manual-open-next');
		document.l10n.setAttributes(nextBtn, 'fulltext-plus-manual-open-next', { n: s.openBatchSize });
		nextBtn.disabled = !s.entries.some(e => e.status === 'waiting' && e.url && !e.opened);

		this.renderWatch(s);

		// Every polling round (default 2 s) sends a new state even when nothing changed. Rebuilding the rows then
		// blanks every Fluent-labelled button until it is translated again (the view flickers) and resets open
		// <select>s, so the table and the unclaimed list are only rebuilt when what they show has changed.
		let rowsSig = JSON.stringify(s.entries);
		if (rowsSig !== this.rowsSig) {
			this.rowsSig = rowsSig;
			let tbody = document.getElementById('ftp-manual-rows');
			tbody.replaceChildren();
			for (let e of s.entries) tbody.appendChild(this.row(e));
		}
		document.getElementById('ftp-manual-empty').hidden = s.entries.length > 0;
		this.renderUnclaimed();
	},

	/** Status line: what is watched, whether it runs, the last check, counts, or why the folder cannot be read. */
	renderWatch(s) {
		let watch = document.getElementById('ftp-manual-watch');
		let w = s.watch;
		let error = w.error;
		watch.classList.toggle('ftp-status-warn', !!error);
		if (error) {
			let id = error.code === 'permission' ? 'fulltext-plus-manual-error-permission'
				: error.code === 'missing' ? 'fulltext-plus-manual-error-missing' : 'fulltext-plus-manual-error-unreadable';
			document.l10n.setAttributes(watch, id, { dir: w.dirShort, error: error.message });
		}
		else if (w.active) {
			let time = w.lastPollAt ? new Date(w.lastPollAt).toLocaleTimeString() : '\u2014';
			document.l10n.setAttributes(watch, 'fulltext-plus-manual-watching', {
				dir: w.dir, mode: s.claimMode, time, seen: w.seen, candidates: w.candidates,
			});
		}
		else {
			document.l10n.setAttributes(watch, this.activeCount() ? 'fulltext-plus-manual-starting' : 'fulltext-plus-manual-idle', { dir: w.dir });
		}

		let scanBtn = document.getElementById('ftp-manual-scan');
		scanBtn.disabled = s.scanning || s.waiting === 0;
		let res = document.getElementById('ftp-manual-scan-result');
		let last = s.lastScan;
		res.hidden = !last || !!last.error;
		if (last && !last.error) {
			document.l10n.setAttributes(res, 'fulltext-plus-manual-scan-summary', {
				n: last.n, attached: last.attached, pending: last.pending, unclaimed: last.unclaimed, days: s.scanDays,
			});
		}
	},

	hostOf(url) {
		try {
			return new URL(url).hostname;
		}
		catch (e) {
			return url;
		}
	},

	row(e) {
		let tr = this.el('tr');
		tr.dataset.key = e.key;
		tr.dataset.status = e.status;
		let title = this.el('td', e.title);
		title.title = e.title;
		tr.appendChild(title);

		let landing = this.el('td');
		if (e.url) {
			let link = this.el('button', this.hostOf(e.url), 'ftp-link');
			link.title = e.url;
			link.addEventListener('click', () => this.manual.openLanding(e.key));
			landing.appendChild(link);
		}
		else {
			landing.textContent = this.str['fulltext-plus-manual-no-landing'];
			landing.className = 'ftp-muted';
		}
		tr.appendChild(landing);

		let status = this.el('td', this.str[this.STATUS_IDS[e.status]] || e.status, 'ftp-st');
		status.classList.add(e.status === 'attached' ? 'ftp-st-success' : e.status === 'pending' ? 'ftp-st-needs-manual' : 'ftp-st-queued');
		if (e.status === 'attached') status.textContent = '✓ ' + status.textContent;
		tr.appendChild(status);

		let actions = this.el('td', undefined, 'ftp-manual-actions');
		if (e.status === 'waiting' || e.status === 'skipped') {
			let open = this.button('fulltext-plus-manual-open', undefined, () => this.manual.openLanding(e.key));
			open.disabled = !e.url;
			actions.appendChild(open);
			actions.appendChild(e.status === 'waiting'
				? this.button('fulltext-plus-manual-skip', undefined, () => this.manual.setStatus(e.key, 'skipped'))
				: this.button('fulltext-plus-manual-restore', undefined, () => this.manual.setStatus(e.key, 'waiting')));
		}
		else if (e.status === 'read-only') {
			// the library does not accept files: nothing to wait for, the row can only be removed
			actions.appendChild(this.button('fulltext-plus-manual-remove', undefined, () => this.manual.remove(e.key)));
		}
		else if (e.status === 'pending' && e.pending) {
			let box = this.el('div', undefined, 'ftp-manual-pending');
			let file = this.el('div', e.pending.fileName, 'ftp-muted');
			file.title = e.pending.fileName;
			box.appendChild(file);
			let select = this.el('select', undefined, 'ftp-select');
			for (let c of e.pending.candidates) {
				let o = this.el('option', c.label + ' (' + Math.round(c.score * 100) + '%)');
				o.value = c.key;
				select.appendChild(o);
			}
			box.appendChild(select);
			box.appendChild(this.button('fulltext-plus-manual-confirm', undefined, () => this.manual.confirmPending(e.key, select.value)));
			box.appendChild(this.button('fulltext-plus-manual-reject', undefined, () => this.manual.rejectPending(e.key)));
			actions.appendChild(box);
		}
		tr.appendChild(actions);

		// drag a PDF from Finder onto the row to attach it to this item
		if (e.status !== 'attached') {
			tr.addEventListener('dragover', (ev) => {
				if (this.hasFiles(ev)) {
					ev.preventDefault();
					tr.dataset.drop = 'true';
				}
			});
			tr.addEventListener('dragleave', () => {
				tr.dataset.drop = 'false';
			});
			tr.addEventListener('drop', (ev) => {
				ev.preventDefault();
				tr.dataset.drop = 'false';
				this.handleDrop(ev, e.key);
			});
		}
		return tr;
	},

	renderUnclaimed() {
		let box = document.getElementById('ftp-manual-unclaimed');
		let list = this.state.unclaimed;
		let targets = this.state.entries.filter(e => e.status !== 'attached' && e.status !== 'read-only');
		let sig = JSON.stringify([list, targets.map(t => [t.key, t.title])]);
		if (sig === this.unclaimedSig) return;
		this.unclaimedSig = sig;
		// keep the item already chosen for a file when the list has to be rebuilt
		let chosen = new Map();
		for (let [path, sel] of this.unclaimedSelects || []) chosen.set(path, sel.value);
		this.unclaimedSelects = new Map();
		box.replaceChildren();
		box.hidden = !list.length;
		if (!list.length) return;
		let h = this.el('h3');
		document.l10n.setAttributes(h, 'fulltext-plus-manual-unclaimed-title');
		box.appendChild(h);
		for (let u of list) {
			let line = this.el('div', undefined, 'ftp-manual-unclaimed-row');
			let name = this.el('span', u.fileName, 'ftp-url');
			name.title = u.path;
			line.appendChild(name);
			let why = this.el('span', undefined, 'ftp-muted');
			if (u.messageId) document.l10n.setAttributes(why, u.messageId, u.messageArgs || undefined);
			else why.textContent = u.message || '';
			line.appendChild(why);
			let select = this.el('select', undefined, 'ftp-select');
			for (let t of targets) {
				let o = this.el('option', t.title);
				o.value = t.key;
				select.appendChild(o);
			}
			this.unclaimedSelects.set(u.path, select);
			if (chosen.has(u.path) && targets.some(t => t.key === chosen.get(u.path))) select.value = chosen.get(u.path);
			line.appendChild(select);
			let assign = this.button('fulltext-plus-manual-assign', undefined, () => this.attach(select.value, u.path));
			assign.disabled = !targets.length;
			line.appendChild(assign);
			line.appendChild(this.button('fulltext-plus-manual-dismiss', undefined, () => this.manual.dismissUnclaimed(u.path)));
			box.appendChild(line);
		}
	},

	/* ---- attaching a file the user chose (drop or "assign") --------------------------------------------------------- */

	hasFiles(ev) {
		let types = Array.from(ev.dataTransfer.types || []);
		return types.includes('application/x-moz-file') || types.includes('Files');
	},

	/** Paths of the dropped files, via Zotero.DragDrop.getDataFromDataTransfer (zotero.js:2530), which also fixes
	 *  percent-escaped macOS paths (zotero.js:2565-2574) and skips folders. */
	dropPaths(ev) {
		let data = Zotero.DragDrop.getDataFromDataTransfer(ev.dataTransfer);
		if (!data || data.dataType !== 'application/x-moz-file' || !Array.isArray(data.data)) return [];
		return data.data.map(f => f && f.path).filter(Boolean);
	},

	async handleDrop(ev, key) {
		let paths = this.dropPaths(ev).filter(p => /\.pdf$/i.test(p));
		if (!paths.length) {
			this.showMessage('fulltext-plus-manual-not-pdf');
			return;
		}
		await this.attach(key, paths[0]);
	},

	async attach(key, path) {
		this.showMessage(null);
		let res = await this.manual.attachFile(key, path);
		if (res.needsConfirm) {
			// the first page does not match this item (or cannot be read): second confirmation
			let text = await this.l10nText(res.unverifiable ? 'fulltext-plus-manual-confirm-unverifiable' : 'fulltext-plus-manual-confirm-mismatch',
				{ score: Math.round((res.score || 0) * 100) });
			let title = await this.l10nText('fulltext-plus-manual-confirm-title');
			if (!Services.prompt.confirm(window, title, text)) return;
			res = await this.manual.attachFile(key, path, { force: true });
		}
		if (!res.ok && res.messageId) {
			// e.g. the item's library is read-only: the controller names the reason as a Fluent message
			this.showMessage(res.messageId, res.messageArgs);
		}
		else if (!res.ok) {
			this.showMessage(res.notPdf ? 'fulltext-plus-manual-not-pdf' : 'fulltext-plus-manual-error', { error: res.message || '' });
		}
	},

	showMessage(id, args) {
		let el = document.getElementById('ftp-manual-message');
		el.hidden = !id;
		if (id) document.l10n.setAttributes(el, id, args);
	},

	async l10nText(id, args) {
		try {
			return (await document.l10n.formatValue(id, args)) || id;
		}
		catch (e) {
			return id;
		}
	},
};
