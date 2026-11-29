// Fulltext Plus — W2: helpers for Zotero's `extra` field ("Key: value" lines). Pure module.

const LINE_RE = /^\s*([A-Za-z][A-Za-z0-9 _.\-]*?)\s*:\s*(?!\/\/)(.*)$/;

/**
 * Split `extra` into lines. Lines of the form "Key: value" get `key` set; every other line has key=null.
 * Lines like "https://example.org" are not key/value lines.
 * @param {string} extra
 * @returns {Array<{key: string|null, value: string, raw: string}>}
 */
export function parseExtra(extra) {
  const text = typeof extra === 'string' ? extra : '';
  if (!text.trim()) return [];
  return text.split(/\r?\n/).map((raw) => {
    const m = LINE_RE.exec(raw);
    if (!m) return { key: null, value: raw.trim(), raw };
    return { key: m[1], value: (m[2] || '').trim(), raw };
  });
}

/**
 * Value of the first `Key: value` line whose key equals `key` (case-insensitive); null when absent.
 * @param {string} extra
 * @param {string} key
 * @returns {string|null}
 */
export function getExtraValue(extra, key) {
  const wanted = String(key).trim().toLowerCase();
  for (const line of parseExtra(extra)) {
    if (line.key !== null && line.key.toLowerCase() === wanted) return line.value;
  }
  return null;
}

/**
 * Append lines to `extra`, skipping lines that are already present verbatim (after trimming).
 * Existing lines keep their order and content; new lines are appended in the given order.
 * @param {string} extra
 * @param {string[]} lines
 * @returns {string}
 */
export function appendExtraLines(extra, lines) {
  const base = typeof extra === 'string' ? extra.replace(/\s+$/, '') : '';
  const present = new Set(base.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const out = [];
  for (const l of lines || []) {
    const line = String(l).trim();
    if (!line || present.has(line)) continue;
    present.add(line);
    out.push(line);
  }
  if (!out.length) return typeof extra === 'string' ? extra : '';
  return base ? `${base}\n${out.join('\n')}` : out.join('\n');
}

/**
 * Lines present in `after` but not in `before` (trimmed, in order). Used to turn an `extra` FieldChange
 * back into the lines to append.
 * @param {string} before
 * @param {string} after
 * @returns {string[]}
 */
export function addedExtraLines(before, after) {
  const had = new Set(String(before || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const out = [];
  for (const l of String(after || '').split(/\r?\n/)) {
    const line = l.trim();
    if (!line || had.has(line)) continue;
    had.add(line);
    out.push(line);
  }
  return out;
}
