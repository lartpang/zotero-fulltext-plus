/* Fulltext Plus: batch progress / result window (DESIGN §7 item 2).
 * Receives a plain `io` object (window.arguments[0]) with: kind, getSnapshot(), subscribe(fn), cancel(),
 * openURL(url), attachRejected(key), retry(keys). All text is Fluent (fulltext-plus.ftl). */

var FTPBatch = {
	io: null,
	unsubscribe: null,
	snap: null,
	str: {},
	filter: 'all',
	selectedKey: null,
	rendering: false,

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
	OUTCOME_IDS: {
		accepted: 'fulltext-plus-outcome-accepted',
		'not-pdf': 'fulltext-plus-outcome-not-pdf',
		'no-pdf-on-page': 'fulltext-plus-outcome-no-pdf-on-page',
		challenge: 'fulltext-plus-outcome-challenge',
		'title-mismatch': 'fulltext-plus-outcome-title-mismatch',
		'title-uncertain': 'fulltext-plus-outcome-title-uncertain',
		'validation-failed': 'fulltext-plus-outcome-validation-failed',
		timeout: 'fulltext-plus-outcome-timeout',
		'http-error': 'fulltext-plus-outcome-http-error',
		'network-error': 'fulltext-plus-outcome-network-error',
		'too-large': 'fulltext-plus-outcome-too-large',
		duplicate: 'fulltext-plus-outcome-duplicate',
		cancelled: 'fulltext-plus-outcome-cancelled',
	},
	SOURCE_IDS: {
		arxiv: 'fulltext-plus-source-arxiv',
		acl: 'fulltext-plus-source-acl',
		'acl-title': 'fulltext-plus-source-acl-title',
		'doi-landing': 'fulltext-plus-source-doi-landing',
		openalex: 'fulltext-plus-source-openalex',
		unpaywall: 'fulltext-plus-source-unpaywall',
		'native-doi': 'fulltext-plus-source-native-doi',
		'native-url': 'fulltext-plus-source-native-url',
		'native-oa': 'fulltext-plus-source-native-oa',
		'native-custom': 'fulltext-plus-source-native-custom',
		'page-meta': 'fulltext-plus-source-page-meta',
		'page-translator': 'fulltext-plus-source-page-translator',
	},
	ORDER: ['running', 'queued', 'success', 'needs-manual', 'mismatch', 'timeout', 'failed', 'none', 'skipped', 'cancelled'],

	l10nSet(el, id, args) {
		document.l10n.setAttributes(el, id, args);
	},

	async l10nText(id, args) {
		try {
			return (await document.l10n.formatValue(id, args)) || id;
		}
		catch (e) {
			return id;
		}
	},

	// Messages: Fluent (messageId + messageArgs) first, the technical fallback text second
	applyMessage(el, obj) {
		if (obj.messageId) {
			document.l10n.setAttributes(el, obj.messageId, obj.messageArgs || undefined);
		}
		else {
			el.textContent = obj.message || '';
		}
	},

	async messageText(obj) {
		if (obj.messageId) return this.l10nText(obj.messageId, obj.messageArgs || undefined);
		return obj.message || '';
	},

	async loadStrings() {
		let ids = [];
		for (let map of [this.STATUS_IDS, this.OUTCOME_IDS, this.SOURCE_IDS]) {
			ids.push(...Object.values(map));
		}
		ids.push('fulltext-plus-batch-all', 'fulltext-plus-batch-confirm-attach',
			'fulltext-plus-batch-detail-attempts', 'fulltext-plus-batch-detail-links',
			'fulltext-plus-batch-detail-message', 'fulltext-plus-batch-detail-no-attempts');
		let values = await document.l10n.formatValues(ids.map(id => ({ id })));
		ids.forEach((id, i) => {
			this.str[id] = values[i] || id;
		});
	},

	async init() {
		let arg = window.arguments[0];
		this.io = (arg && arg.wrappedJSObject) || arg;
		if (this.io.registerWindow) this.io.registerWindow(window);
		await document.l10n.ready;
		await this.loadStrings();
		await FTPProgress.ready();
		this.panel = FTPProgress.mount(document.getElementById('ftp-progress-area'), {
			onCancel: () => this.io.cancel(),
			onChip: (st) => {
				this.filter = this.filter === st ? 'all' : st;
				this.render();
			},
		});
		document.getElementById('ftp-filter').addEventListener('change', (e) => {
			this.filter = e.target.value;
			this.render();
		});
		document.getElementById('ftp-open-url').addEventListener('click', () => this.openLandingPage());
		document.getElementById('ftp-attach-rejected').addEventListener('click', () => this.attachRejected());
		document.getElementById('ftp-retry').addEventListener('click', () => this.retry());
		document.getElementById('ftp-copy').addEventListener('click', () => this.copyTSV());

		this.unsubscribe = this.io.subscribe(snap => this.onState(snap));

		// tabs: results of the search / manual downloads (queue of items that need a manual download)
		document.getElementById('ftp-tab-results').addEventListener('click', () => this.showTab('results'));
		document.getElementById('ftp-tab-manual').addEventListener('click', () => this.showTab('manual'));
		let hasManual = !!this.io.manual;
		document.getElementById('ftp-tab-manual').hidden = !hasManual;
		document.getElementById('ftp-tab-results').hidden = this.io.kind === 'queue';
		if (hasManual) {
			await FTPManual.init(this.io.manual, {
				onState: (st) => {
					let n = st.waiting + st.pendingCount;
					document.getElementById('ftp-manual-count').textContent = n ? '(' + n + ')' : '';
				},
			});
		}
		this.showTab(hasManual && this.io.initialTab === 'manual' ? 'manual' : 'results');
	},

	showTab(name) {
		let manual = name === 'manual' && !!this.io.manual;
		document.getElementById('ftp-results-view').hidden = manual;
		document.getElementById('ftp-tab-results').dataset.active = String(!manual);
		document.getElementById('ftp-tab-manual').dataset.active = String(manual);
		if (this.io.manual) {
			if (manual) FTPManual.show();
			else FTPManual.hide();
		}
	},

	destroy() {
		if (this.io && this.io.manual) FTPManual.destroy();
		if (this.unsubscribe) this.unsubscribe();
		if (this.io && this.io.windowClosed) this.io.windowClosed(window);
	},

	statusLabel(status) {
		return this.str[this.STATUS_IDS[status]] || status;
	},

	onState(snap) {
		this.snap = snap;
		this.render();
	},

	pickRows() {
		let rows = this.snap.rows;
		if (this.filter !== 'all') rows = rows.filter(r => r.status === this.filter);
		return rows;
	},

	render() {
		let s = this.snap;
		if (!s) return;
		document.getElementById('ftp-title').textContent = s.title;
		this.panel.render(FTPProgress.fromBatch(s, {
			phaseId: s.isRunning ? 'fulltext-plus-batch-live-running' : (s.cancelled ? 'fulltext-plus-batch-live-cancelled' : 'fulltext-plus-batch-live-done'),
			phaseArgs: { finished: s.finished, total: s.total, running: s.running, queued: s.queued },
			activeChip: this.filter === 'all' ? null : this.filter,
		}));

		// filter select: rebuilt only when the set of statuses changes, so an open drop-down is not disturbed
		let select = document.getElementById('ftp-filter');
		let present = this.ORDER.filter(st => s.counts[st]);
		let signature = present.join(',') + '|' + this.filter;
		if (select.dataset.signature !== signature) {
			select.dataset.signature = signature;
			select.replaceChildren();
			let addOpt = (value, label) => {
				let opt = document.createElementNS('http://www.w3.org/1999/xhtml', 'option');
				opt.value = value;
				opt.textContent = label;
				opt.selected = this.filter === value;
				select.appendChild(opt);
			};
			addOpt('all', this.str['fulltext-plus-batch-all']);
			for (let st of present) addOpt(st, this.statusLabel(st));
		}

		// table
		let tbody = document.getElementById('ftp-rows');
		tbody.replaceChildren();
		for (let row of this.pickRows()) {
			let tr = document.createElementNS('http://www.w3.org/1999/xhtml', 'tr');
			tr.dataset.key = row.key;
			tr.dataset.selected = String(row.key === this.selectedKey);
			let cell = (text, cls, title) => {
				let td = document.createElementNS('http://www.w3.org/1999/xhtml', 'td');
				if (cls) td.className = cls;
				td.textContent = text;
				td.title = title || text;
				tr.appendChild(td);
				return td;
			};
			cell(row.title);
			let statusCell = cell(this.statusLabel(row.status), 'ftp-st ftp-st-' + row.status, row.message || undefined);
			if (row.messageId) this.messageText(row).then((text) => { statusCell.title = text; });
			let src = row.source ? (this.str[this.SOURCE_IDS[row.source]] || row.source) : '';
			cell([src, row.host].filter(Boolean).join(' \u00b7 '));
			cell(row.score === null || row.score === undefined ? '' : row.score + '%', 'ftp-num');
			cell(row.elapsedMs === null || row.elapsedMs === undefined ? '' : (row.elapsedMs / 1000).toFixed(1) + ' s', 'ftp-num');
			tr.addEventListener('click', () => {
				this.selectedKey = row.key;
				this.render();
			});
			tbody.appendChild(tr);
		}

		this.renderDetail();

		// buttons
		let failedKeys = s.rows.filter(r => r.status === 'timeout' || r.status === 'failed');
		document.getElementById('ftp-retry').disabled = s.isRunning || !failedKeys.length;
		let selected = this.selectedRow();
		document.getElementById('ftp-open-url').disabled = !(selected && this.linksOf(selected).length);
		document.getElementById('ftp-attach-rejected').disabled = !(selected && selected.hasRejected && !s.isRunning);
	},

	selectedRow() {
		return this.snap && this.snap.rows.find(r => r.key === this.selectedKey) || null;
	},

	linksOf(row) {
		let links = [...row.manualLinks];
		for (let a of row.attempts) {
			if (a.landingURL && !links.includes(a.landingURL)) links.push(a.landingURL);
		}
		return links;
	},

	renderDetail() {
		let box = document.getElementById('ftp-detail');
		box.replaceChildren();
		let row = this.selectedRow();
		if (!row) return;
		let h = (tag, text, cls) => {
			let el = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
			if (text !== undefined) el.textContent = text;
			if (cls) el.className = cls;
			return el;
		};
		box.appendChild(h('h3', row.title));
		if (row.messageId || row.message) {
			let p = h('div');
			p.appendChild(h('strong', this.str['fulltext-plus-batch-detail-message'] + ': '));
			let text = h('span');
			this.applyMessage(text, row);
			p.appendChild(text);
			box.appendChild(p);
		}
		let links = this.linksOf(row);
		if (links.length) {
			box.appendChild(h('strong', this.str['fulltext-plus-batch-detail-links']));
			let ul = h('div');
			for (let url of links) {
				let b = h('button', url, 'ftp-link ftp-url');
				b.addEventListener('click', () => this.io.openURL(url));
				ul.appendChild(b);
				ul.appendChild(h('br'));
			}
			box.appendChild(ul);
		}
		if (row.attempts.length) {
			box.appendChild(h('strong', this.str['fulltext-plus-batch-detail-attempts']));
			let table = h('table');
			for (let a of row.attempts) {
				let tr = h('tr');
				tr.appendChild(h('td', this.str[this.SOURCE_IDS[a.sourceId]] || a.sourceId));
				tr.appendChild(h('td', this.str[this.OUTCOME_IDS[a.outcome]] || a.outcome, 'ftp-st ftp-st-' + a.outcome));
				let info = [];
				if (a.httpStatus) info.push('HTTP ' + a.httpStatus);
				if (a.titleScore !== null && a.titleScore !== undefined) info.push(a.titleScore + '%');
				if (a.elapsedMs !== null && a.elapsedMs !== undefined) info.push((a.elapsedMs / 1000).toFixed(1) + ' s');
				tr.appendChild(h('td', info.join(' \u00b7 '), 'ftp-muted'));
				let msg = h('td', undefined, 'ftp-muted');
				this.applyMessage(msg, a);
				tr.appendChild(msg);
				tr.appendChild(h('td', a.url || a.finalURL, 'ftp-url ftp-muted'));
				table.appendChild(tr);
			}
			box.appendChild(table);
		}
		else if (this.io.kind === 'find' || this.io.kind === 'replace') {
			box.appendChild(h('div', this.str['fulltext-plus-batch-detail-no-attempts'], 'ftp-muted'));
		}
	},

	openLandingPage() {
		let row = this.selectedRow();
		if (!row) return;
		let links = this.linksOf(row);
		if (links.length) this.io.openURL(links[0]);
	},

	async attachRejected() {
		let row = this.selectedRow();
		if (!row || !row.hasRejected) return;
		// second confirmation: this PDF failed the title check
		if (!window.confirm(this.str['fulltext-plus-batch-confirm-attach'])) return;
		let res = await this.io.attachRejected(row.key);
		if (res && !res.ok && res.message) window.alert(res.message);
	},

	async retry() {
		let keys = this.snap.rows.filter(r => r.status === 'timeout' || r.status === 'failed').map(r => r.key);
		if (keys.length) await this.io.retry(keys);
	},

	async copyTSV() {
		let clean = v => String(v === null || v === undefined ? '' : v).replace(/[\t\r\n]+/g, ' ');
		let lines = [];
		for (let r of this.pickRows()) {
			lines.push([
				r.title, this.statusLabel(r.status), r.source, r.host,
				r.score === null ? '' : r.score, r.elapsedMs === null ? '' : r.elapsedMs,
				await this.messageText(r), r.manualLinks.join(' '),
			].map(clean).join('\t'));
		}
		let helper = Components.classes['@mozilla.org/widget/clipboardhelper;1']
			.getService(Components.interfaces.nsIClipboardHelper);
		helper.copyString(lines.join('\n'));
	},
};
