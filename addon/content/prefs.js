/* Fulltext Plus preference pane script. Loaded by Zotero into a sandbox whose prototype is the
 * preferences window (so `document`, `Zotero`, `Services` are available), BEFORE the pane markup is
 * inserted. The markup is initialised from the capturing 'load' event that Zotero dispatches at the
 * pane's top-level element; inline attribute handlers are not used because they would not see this sandbox. */


/* Pure helpers for the per-host rate rules (preference hostRulesJSON = { host: { maxConcurrent, minIntervalMs } }).
 * No DOM here: the settings pane edits the rules through these functions, and unit tests call them directly. */
var FTPHostRules = {
	// Mirrors DEFAULT_HOST_RULES in src/core/types.mjs (checked by test/unit/addon/prefs.test.mjs)
	DEFAULT_RULES: {
		'arxiv.org': { maxConcurrent: 1, minIntervalMs: 1000 },
		'export.arxiv.org': { maxConcurrent: 1, minIntervalMs: 3000 },
		'api.crossref.org': { maxConcurrent: 3, minIntervalMs: 0 },
		'api.openalex.org': { maxConcurrent: 3, minIntervalMs: 0 },
		'api.unpaywall.org': { maxConcurrent: 2, minIntervalMs: 0 },
		'dblp.org': { maxConcurrent: 1, minIntervalMs: 1000 },
	},
	// The hosts each source talks to; the first one carries the row's values
	SOURCE_HOSTS: {
		acl: ['aclanthology.org'],
		arxiv: ['arxiv.org', 'export.arxiv.org'],
		openalex: ['api.openalex.org'],
		unpaywall: ['api.unpaywall.org'],
	},
	SHARED_WITH: { 'acl-title': 'acl' },
	// arXiv asks API clients (export.arxiv.org) to wait at least 3 s between requests
	EXPORT_ARXIV_MIN_MS: 3000,
	MIN_CONCURRENT: 1,
	MAX_CONCURRENT: 10,
	MIN_INTERVAL_S: 0,
	MAX_INTERVAL_S: 60,

	parse(json) {
		let out = {};
		let obj;
		try {
			obj = JSON.parse(json);
		}
		catch (e) {
			return out;
		}
		if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
		for (let [host, r] of Object.entries(obj)) {
			if (!r || typeof r !== 'object') continue;
			let rule = {};
			if (Number.isFinite(r.maxConcurrent)) rule.maxConcurrent = Math.max(1, Math.round(r.maxConcurrent));
			if (Number.isFinite(r.minIntervalMs)) rule.minIntervalMs = Math.max(0, Math.round(r.minIntervalMs));
			out[host.toLowerCase()] = rule;
		}
		return out;
	},

	stringify(rules) {
		return JSON.stringify(rules);
	},

	/** Every host that belongs to a source row (these are not listed under "other interfaces"). */
	managedHosts() {
		return Object.values(this.SOURCE_HOSTS).flat();
	},

	isManaged(host) {
		return this.managedHosts().includes(host);
	},

	/** "3" -> { ok: true, value: 3 }; only whole numbers in MIN..MAX. */
	parseConcurrent(text) {
		let t = String(text === undefined || text === null ? '' : text).trim();
		if (!/^\d+$/.test(t)) return { ok: false };
		let n = parseInt(t, 10);
		return n >= this.MIN_CONCURRENT && n <= this.MAX_CONCURRENT ? { ok: true, value: n } : { ok: false };
	},

	/** Seconds as typed ("0.5", "2") -> milliseconds; 0..MAX seconds. */
	parseIntervalSeconds(text) {
		let t = String(text === undefined || text === null ? '' : text).trim();
		if (!/^\d+(\.\d+)?$/.test(t)) return { ok: false };
		let n = Number(t);
		return n >= this.MIN_INTERVAL_S && n <= this.MAX_INTERVAL_S ? { ok: true, value: Math.round(n * 1000) } : { ok: false };
	},

	/** A bare host name (no scheme, path or port), lower-cased; null when it does not look like one. */
	normalizeHost(text) {
		let h = String(text === undefined || text === null ? '' : text).trim().toLowerCase();
		if (h.length > 253) return null;
		return /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(h) ? h : null;
	},

	/** Form values of a source row: its own rule, or the global concurrency and no interval when it has none. */
	sourceRule(rules, sourceId, globalConcurrent) {
		let hosts = this.SOURCE_HOSTS[sourceId];
		let r = hosts && rules[hosts[0]];
		return {
			maxConcurrent: r && Number.isFinite(r.maxConcurrent) ? r.maxConcurrent : globalConcurrent,
			minIntervalMs: r && Number.isFinite(r.minIntervalMs) ? r.minIntervalMs : 0,
			explicit: !!r,
		};
	},

	/** New rules with the row's values applied to its hosts (export.arxiv.org keeps its 3 s minimum). */
	withSourceRule(rules, sourceId, { maxConcurrent, minIntervalMs }) {
		let hosts = this.SOURCE_HOSTS[sourceId];
		if (!hosts) return { ...rules };
		let out = { ...rules };
		hosts.forEach((host, i) => {
			out[host] = {
				maxConcurrent,
				minIntervalMs: i === 0 ? minIntervalMs : Math.max(minIntervalMs, this.EXPORT_ARXIV_MIN_MS),
			};
		});
		return out;
	},

	/** Hosts that belong to no source: Crossref, DBLP and anything the user added. */
	otherHosts(rules, globalConcurrent) {
		return Object.entries(rules)
			.filter(([host]) => !this.isManaged(host))
			.map(([host, r]) => ({
				host,
				maxConcurrent: Number.isFinite(r.maxConcurrent) ? r.maxConcurrent : globalConcurrent,
				minIntervalMs: Number.isFinite(r.minIntervalMs) ? r.minIntervalMs : 0,
			}));
	},

	withOtherHost(rules, host, { maxConcurrent, minIntervalMs }) {
		return { ...rules, [host]: { maxConcurrent, minIntervalMs } };
	},

	withoutHost(rules, host) {
		let out = { ...rules };
		delete out[host];
		return out;
	},

	defaults() {
		return JSON.parse(JSON.stringify(this.DEFAULT_RULES));
	},
};

var FTPPrefs = {
	PREFIX: 'extensions.fulltext-plus.',
	RULES: [
		'doi-format', 'missing-doi', 'doi-mismatch', 'arxiv-preprint', 'proceedings-as-journal',
		'lrec-as-journal', 'working-notes', 'acl-published', 'dataset', 'webpage', 'thesis',
		'missing-venue', 'published-version',
	],
	// Mirrors DEFAULT_SOURCES in src/core/types.mjs (checked by test/unit/addon/prefs.test.mjs)
	DEFAULT_SOURCES: [
		{ id: 'acl', enabled: true, priority: 10 },
		{ id: 'arxiv', enabled: true, priority: 20 },
		{ id: 'native-doi', enabled: true, priority: 30 },
		{ id: 'doi-landing', enabled: true, priority: 35 },
		{ id: 'native-url', enabled: true, priority: 40 },
		{ id: 'openalex', enabled: true, priority: 50 },
		{ id: 'unpaywall', enabled: true, priority: 60 },
		{ id: 'native-oa', enabled: true, priority: 70 },
		{ id: 'native-custom', enabled: true, priority: 80 },
		{ id: 'acl-title', enabled: true, priority: 90 },
	],
	str: {},
	initialised: false,

	async init() {
		if (this.initialised) return;
		this.initialised = true;
		await document.l10n.ready;

		let ids = [];
		for (let r of this.RULES) ids.push('fulltext-plus-rule-' + r);
		for (let s of this.DEFAULT_SOURCES) ids.push('fulltext-plus-source-' + s.id, 'fulltext-plus-source-desc-' + s.id);
		ids.push('fulltext-plus-pref-drag-handle', 'fulltext-plus-pref-rate-concurrent',
			'fulltext-plus-pref-rate-interval', 'fulltext-plus-pref-rate-global', 'fulltext-plus-pref-rate-shared-acl',
			'fulltext-plus-pref-rate-arxiv-note', 'fulltext-plus-pref-rate-host', 'fulltext-plus-pref-rate-delete',
			'fulltext-plus-pref-rate-add');
		let values = await document.l10n.formatValues(ids.map(id => ({ id })));
		ids.forEach((id, i) => {
			this.str[id] = values[i] || id;
		});

		this.renderSources();
		this.renderRules();
		this.bindResets();
		this.bindContact();
		this.renderOtherHosts();
		this.bindManualBrowse();
	},

	el(tag, text, cls) {
		let e = document.createElementNS('http://www.w3.org/1999/xhtml', tag);
		if (text !== undefined && text !== null) e.textContent = text;
		if (cls) e.className = cls;
		return e;
	},

	getPref(key) {
		return Zotero.Prefs.get(this.PREFIX + key, true);
	},

	setPref(key, value) {
		Zotero.Prefs.set(this.PREFIX + key, value, true);
	},

	/* ---- sources ------------------------------------------------------------------------------------ */

	defaultSources() {
		return this.DEFAULT_SOURCES.map(s => ({ ...s }));
	},

	readSources() {
		let saved = [];
		try {
			saved = JSON.parse(this.getPref('sourcesJSON'));
			if (!Array.isArray(saved)) saved = [];
		}
		catch (e) {
			saved = [];
		}
		let byId = new Map();
		for (let s of saved) {
			if (s && this.DEFAULT_SOURCES.some(d => d.id === s.id) && !byId.has(s.id)) {
				byId.set(s.id, { id: s.id, enabled: s.enabled !== false, priority: Number(s.priority) || 0 });
			}
		}
		for (let d of this.defaultSources()) {
			if (!byId.has(d.id)) byId.set(d.id, { ...d });
		}
		return [...byId.values()].sort((a, b) => a.priority - b.priority);
	},

	saveSources(list, focusId) {
		list.forEach((s, i) => {
			s.priority = (i + 1) * 10;
		});
		this.setPref('sourcesJSON', JSON.stringify(list));
		this.renderSources(focusId);
	},

	/**
	 * Pure reorder: the list with the item at `from` moved so that it lands at index `to` of the result.
	 * Out-of-range or no-op moves return the list unchanged (same array).
	 */
	moveSource(list, from, to) {
		if (!Number.isInteger(from) || !Number.isInteger(to)) return list;
		if (from < 0 || from >= list.length) return list;
		to = Math.max(0, Math.min(list.length - 1, to));
		if (from === to) return list;
		let out = list.slice();
		let [moved] = out.splice(from, 1);
		out.splice(to, 0, moved);
		return out;
	},

	/** Index the dragged row should land on, given the target row and whether the pointer is in its lower half. */
	dropIndex(from, target, after) {
		let insertAt = target + (after ? 1 : 0); // position in the list before the dragged row is taken out
		return insertAt > from ? insertAt - 1 : insertAt;
	},

	DRAG_TYPE: 'application/x-ftplus-source-order',

	/**
	 * One block per source, three lines: [handle, checkbox, name] / request rate (or why it has none) / description.
	 * Order is changed by dragging the handle (or the whole name line); Alt+↑/↓ on the focused handle does the same.
	 */
	renderSources(focusId) {
		let box = document.getElementById('ftp-source-list');
		if (!box) return;
		box.replaceChildren();
		let list = this.readSources();
		let clearMarks = () => {
			for (let r of box.children || []) delete r.dataset.drop;
		};
		list.forEach((s, i) => {
			let row = this.el('div', undefined, 'ftp-source-row');
			row.dataset.disabled = String(!s.enabled);
			row.dataset.sourceId = s.id;

			// line 1: drag handle, enable checkbox, name
			let head = this.el('div', undefined, 'ftp-source-head');
			let handle = this.el('span', '⠿', 'ftp-drag-handle');
			handle.setAttribute('draggable', 'true');
			handle.setAttribute('tabindex', '0');
			handle.setAttribute('role', 'button');
			handle.title = this.str['fulltext-plus-pref-drag-handle'];
			handle.setAttribute('aria-label', (this.str['fulltext-plus-source-' + s.id] || s.id) + ' — ' + this.str['fulltext-plus-pref-drag-handle']);
			handle.addEventListener('dragstart', (ev) => {
				ev.dataTransfer.setData(this.DRAG_TYPE, String(i));
				ev.dataTransfer.effectAllowed = 'move';
				try { ev.dataTransfer.setDragImage(row, 12, 12); } catch (e) { /* keep the default image */ }
				row.dataset.dragging = 'true';
			});
			handle.addEventListener('dragend', () => {
				delete row.dataset.dragging;
				clearMarks();
			});
			handle.addEventListener('keydown', (ev) => {
				if (!ev.altKey || (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown')) return;
				ev.preventDefault();
				let next = this.moveSource(list, i, ev.key === 'ArrowUp' ? i - 1 : i + 1);
				if (next !== list) this.saveSources(next, s.id);
			});
			let cb = this.el('input');
			cb.type = 'checkbox';
			cb.checked = s.enabled;
			cb.addEventListener('change', () => {
				s.enabled = cb.checked;
				this.saveSources(list, s.id);
			});
			head.append(handle, cb, this.el('span', this.str['fulltext-plus-source-' + s.id] || s.id, 'ftp-source-name'));
			row.appendChild(head);

			// line 2: request rate; line 3: what the source does
			row.appendChild(this.rateBlock(s.id));
			let desc = this.el('div', this.str['fulltext-plus-source-desc-' + s.id] || '', 'ftp-source-desc');
			if (s.id === 'arxiv') desc.appendChild(this.el('span', ' ' + this.str['fulltext-plus-pref-rate-arxiv-note']));
			row.appendChild(desc);

			// drop target: the whole block; upper half = before this row, lower half = after it
			let isOurs = (ev) => [...(ev.dataTransfer?.types || [])].includes(this.DRAG_TYPE);
			let isAfter = (ev) => {
				let r = row.getBoundingClientRect?.();
				return r ? ev.clientY > r.top + r.height / 2 : false;
			};
			row.addEventListener('dragover', (ev) => {
				if (!isOurs(ev)) return;
				ev.preventDefault();
				ev.dataTransfer.dropEffect = 'move';
				clearMarks();
				row.dataset.drop = isAfter(ev) ? 'after' : 'before';
			});
			row.addEventListener('dragleave', () => {
				delete row.dataset.drop;
			});
			row.addEventListener('drop', (ev) => {
				if (!isOurs(ev)) return;
				ev.preventDefault();
				clearMarks();
				let from = parseInt(ev.dataTransfer.getData(this.DRAG_TYPE), 10);
				let moving = list[from];
				let next = this.moveSource(list, from, this.dropIndex(from, i, isAfter(ev)));
				if (next !== list) this.saveSources(next, moving && moving.id);
			});
			box.appendChild(row);
			if (focusId === s.id) {
				try { handle.focus(); } catch (e) { /* not focusable in this context */ }
			}
		});
	},

	/* ---- metadata rules --------------------------------------------------------------------------------- */

	readDisabledRules() {
		try {
			let v = JSON.parse(this.getPref('metadata.disabledRulesJSON'));
			return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [];
		}
		catch (e) {
			return [];
		}
	},

	renderRules() {
		let box = document.getElementById('ftp-rule-list');
		if (!box) return;
		box.replaceChildren();
		let disabled = new Set(this.readDisabledRules());
		for (let rule of this.RULES) {
			let label = this.el('label');
			let cb = this.el('input');
			cb.type = 'checkbox';
			cb.checked = !disabled.has(rule);
			cb.addEventListener('change', () => {
				let current = new Set(this.readDisabledRules());
				if (cb.checked) current.delete(rule);
				else current.add(rule);
				this.setPref('metadata.disabledRulesJSON', JSON.stringify([...current]));
			});
			label.appendChild(cb);
			label.appendChild(document.createTextNode(' ' + (this.str['fulltext-plus-rule-' + rule] || rule)));
			box.appendChild(label);
		}
	},

	/* ---- resets, contact status, JSON validation ------------------------------------------------------ */

	bindResets() {
		document.getElementById('ftp-sources-reset').addEventListener('click', () => {
			Zotero.Prefs.clear(this.PREFIX + 'sourcesJSON', true);
			this.renderSources();
		});
		document.getElementById('ftp-host-rules-reset').addEventListener('click', () => {
			// back to DEFAULT_HOST_RULES (the default value of the preference)
			Zotero.Prefs.clear(this.PREFIX + 'hostRulesJSON', true);
			this.renderSources();
			this.renderOtherHosts();
		});
	},

	bindContact() {
		let input = document.getElementById('ftp-contact-email');
		let status = document.getElementById('ftp-unpaywall-status');
		let update = () => {
			let has = !!(input.value || '').trim();
			status.classList.toggle('ftp-status-warn', !has);
			document.l10n.setAttributes(status, has ? 'fulltext-plus-pref-unpaywall-ready' : 'fulltext-plus-pref-unpaywall-missing');
		};
		input.addEventListener('input', update);
		input.addEventListener('change', update);
		input.addEventListener('syncfrompreference', update);
		update();
	},

	bindManualBrowse() {
		let button = document.getElementById('ftp-manual-browse');
		button.addEventListener('click', async () => {
			let { FilePicker } = ChromeUtils.importESModule('chrome://zotero/content/modules/filePicker.mjs');
			let fp = new FilePicker();
			fp.init(window, await document.l10n.formatValue('fulltext-plus-pref-manual-browse-title'), fp.modeGetFolder);
			let current = this.getPref('manual.downloadDir');
			if (current) fp.displayDirectory = current;
			if ((await fp.show()) == fp.returnOK) {
				// the bound text field follows the preference
				this.setPref('manual.downloadDir', fp.file);
			}
		});
	},

	/* ---- request rates: per source row and "other interfaces" ----------------------------------------------------- */

	readRules() {
		return FTPHostRules.parse(this.getPref('hostRulesJSON'));
	},

	writeRules(rules) {
		this.setPref('hostRulesJSON', FTPHostRules.stringify(rules));
		this.updatePreview();
	},

	globalConcurrent() {
		let n = Number(this.getPref('perHostMaxConcurrent'));
		return Number.isFinite(n) && n >= 1 ? n : 2;
	},

	/** Read-only JSON preview inside the collapsed "Advanced" section. */
	updatePreview() {
		let area = document.getElementById('ftp-host-rules-preview');
		if (area) area.value = JSON.stringify(this.readRules(), null, 2);
	},

	numberInput(value, min, max, step) {
		let input = this.el('input', undefined, 'ftp-rate-input');
		input.type = 'number';
		input.min = String(min);
		input.max = String(max);
		input.step = String(step);
		input.value = String(value);
		return input;
	},

	hint() {
		let h = this.el('span', undefined, 'ftp-status-warn ftp-rate-hint');
		h.hidden = true;
		return h;
	},

	showHint(hint, id, args) {
		hint.hidden = !id;
		if (id) document.l10n.setAttributes(hint, id, args);
	},

	/** Validate both fields of a rate pair; shows the reason next to the field and returns null when invalid. */
	readPair(conInput, intInput, hint) {
		let con = FTPHostRules.parseConcurrent(conInput.value);
		let iv = FTPHostRules.parseIntervalSeconds(intInput.value);
		conInput.dataset.invalid = String(!con.ok);
		intInput.dataset.invalid = String(!iv.ok);
		if (!con.ok) {
			this.showHint(hint, 'fulltext-plus-pref-rate-invalid-concurrent', { min: FTPHostRules.MIN_CONCURRENT, max: FTPHostRules.MAX_CONCURRENT });
			return null;
		}
		if (!iv.ok) {
			this.showHint(hint, 'fulltext-plus-pref-rate-invalid-interval', { min: FTPHostRules.MIN_INTERVAL_S, max: FTPHostRules.MAX_INTERVAL_S });
			return null;
		}
		this.showHint(hint, null);
		return { maxConcurrent: con.value, minIntervalMs: iv.value };
	},

	pairFields(rule) {
		let con = this.numberInput(rule.maxConcurrent, FTPHostRules.MIN_CONCURRENT, FTPHostRules.MAX_CONCURRENT, 1);
		let iv = this.numberInput(rule.minIntervalMs / 1000, FTPHostRules.MIN_INTERVAL_S, FTPHostRules.MAX_INTERVAL_S, 0.5);
		return { con, iv };
	},

	labelled(text, input) {
		let l = this.el('label', undefined, 'ftp-rate-label');
		l.appendChild(document.createTextNode(text + ' '));
		l.appendChild(input);
		return l;
	},

	/** Second line of a source row: its request rate, or why it has none. */
	rateBlock(sourceId) {
		let block = this.el('div', undefined, 'ftp-source-rate');
		if (!FTPHostRules.SOURCE_HOSTS[sourceId]) {
			let shared = FTPHostRules.SHARED_WITH[sourceId];
			let note = this.el('span', this.str[shared ? 'fulltext-plus-pref-rate-shared-acl' : 'fulltext-plus-pref-rate-global'], 'ftp-muted');
			block.appendChild(note);
			return block;
		}
		let rule = FTPHostRules.sourceRule(this.readRules(), sourceId, this.globalConcurrent());
		let { con, iv } = this.pairFields(rule);
		let hint = this.hint();
		let onChange = () => {
			let pair = this.readPair(con, iv, hint);
			if (pair) this.writeRules(FTPHostRules.withSourceRule(this.readRules(), sourceId, pair));
		};
		con.addEventListener('change', onChange);
		iv.addEventListener('change', onChange);
		block.append(
			this.labelled(this.str['fulltext-plus-pref-rate-concurrent'], con),
			this.labelled(this.str['fulltext-plus-pref-rate-interval'], iv),
			hint);
		return block;
	},

	renderOtherHosts() {
		let box = document.getElementById('ftp-other-hosts');
		if (!box) return;
		box.replaceChildren();
		let table = this.el('table', undefined, 'ftp-rate-table');
		let head = this.el('tr');
		for (let id of ['fulltext-plus-pref-rate-host', 'fulltext-plus-pref-rate-concurrent', 'fulltext-plus-pref-rate-interval']) {
			head.appendChild(this.el('th', this.str[id]));
		}
		head.appendChild(this.el('th'));
		table.appendChild(head);

		for (let r of FTPHostRules.otherHosts(this.readRules(), this.globalConcurrent())) {
			let tr = this.el('tr');
			tr.dataset.host = r.host;
			tr.appendChild(this.el('td', r.host, 'ftp-url'));
			let { con, iv } = this.pairFields(r);
			let hint = this.hint();
			let onChange = () => {
				let pair = this.readPair(con, iv, hint);
				if (pair) this.writeRules(FTPHostRules.withOtherHost(this.readRules(), r.host, pair));
			};
			con.addEventListener('change', onChange);
			iv.addEventListener('change', onChange);
			let tdCon = this.el('td');
			tdCon.appendChild(con);
			let tdIv = this.el('td');
			tdIv.append(iv, hint);
			let del = this.el('button', this.str['fulltext-plus-pref-rate-delete']);
			del.addEventListener('click', () => {
				this.writeRules(FTPHostRules.withoutHost(this.readRules(), r.host));
				this.renderOtherHosts();
			});
			let tdDel = this.el('td');
			tdDel.appendChild(del);
			tr.append(tdCon, tdIv, tdDel);
			table.appendChild(tr);
		}

		// last row: add a host
		let add = this.el('tr', undefined, 'ftp-rate-add');
		let hostInput = this.el('input');
		hostInput.type = 'text';
		hostInput.spellcheck = false;
		hostInput.placeholder = 'api.example.org';
		let { con, iv } = this.pairFields({ maxConcurrent: this.globalConcurrent(), minIntervalMs: 0 });
		let hint = this.hint();
		let button = this.el('button', this.str['fulltext-plus-pref-rate-add']);
		button.addEventListener('click', () => {
			let host = FTPHostRules.normalizeHost(hostInput.value);
			hostInput.dataset.invalid = String(!host);
			if (!host) return this.showHint(hint, 'fulltext-plus-pref-rate-invalid-host');
			if (FTPHostRules.isManaged(host)) return this.showHint(hint, 'fulltext-plus-pref-rate-host-managed');
			if (this.readRules()[host]) return this.showHint(hint, 'fulltext-plus-pref-rate-host-exists');
			let pair = this.readPair(con, iv, hint);
			if (!pair) return undefined;
			this.writeRules(FTPHostRules.withOtherHost(this.readRules(), host, pair));
			this.renderOtherHosts();
			return undefined;
		});
		let tdHost = this.el('td');
		tdHost.appendChild(hostInput);
		let tdCon = this.el('td');
		tdCon.appendChild(con);
		let tdIv = this.el('td');
		tdIv.append(iv, hint);
		let tdBtn = this.el('td');
		tdBtn.appendChild(button);
		add.append(tdHost, tdCon, tdIv, tdBtn);
		table.appendChild(add);
		box.appendChild(table);
		this.updatePreview();
	},
};

document.addEventListener('load', (event) => {
	if (event.target && event.target.id === 'ftp-prefs-root') {
		FTPPrefs.init().catch(e => Zotero.logError(e));
	}
}, true);
