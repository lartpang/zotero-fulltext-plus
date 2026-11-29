#!/usr/bin/env node
// check-api: enforces scripts/api-allowlist.json (the machine-readable copy of DESIGN.md §9).
//   1. every `Zotero.<path>` / `ZoteroPane.<path>` access in src/zotero/**, addon/**, test/zotero/** (comments
//      ignored) must be covered by an `allowed` entry (prefix match on the dotted path);
//      test/zotero/** may additionally use `testOnly` entries;
//   2. method calls on conventionally named item/collection variables must be listed in `itemMethods`; so must every
//      member accessed on a variable named `library` (`library.editable`, ...; entries named `library.<member>`);
//   3. platform APIs (IOUtils., PathUtils., FileUtils., Services., ChromeUtils., Cc[, Components.classes and the
//      .mozGetDataAt/.mozFullPath/.mozItemCount/.mozSetDataAt accessors) in the same files must be covered by the
//      `platform` list (prefix match). Entries in `platformPending` are let through with a warning until the
//      leader has approved them; the warning is printed on every run while the list is not empty;
//   4. none of the `forbidden` patterns may occur anywhere in src/**, addon/** or test/zotero/** (comments included).
// Violations are printed as file:line and make the process exit with code 1; warnings do not.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');

const API_SCAN_EXT = new Set(['.js', '.mjs', '.xhtml', '.xml']);
const FORBIDDEN_SCAN_EXT = new Set(['.js', '.mjs', '.xhtml', '.xml', '.json', '.css', '.ftl', '.svg', '.html', '.txt']);
const ITEM_VARS = ['item', 'zItem', 'it', 'att', 'attachment', 'parent', 'live', 'collection'];
// A Zotero.Library is read through accessors (library.editable, ...), so every `library.<member>` access, call or not,
// must be listed in `itemMethods` under a `library.` name.
const LIBRARY_VAR = 'library';

function extOf(p) {
  const i = p.lastIndexOf('.');
  return i < 0 ? '' : p.slice(i);
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.DS_Store' || name.startsWith('.git')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

/** Blank out comments but keep line structure so reported line numbers stay correct. */
export function stripComments(text, ext) {
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  let out = text;
  if (ext === '.xhtml' || ext === '.xml') out = out.replace(/<!--[\s\S]*?-->/g, blank);
  out = out.replace(/\/\*[\s\S]*?\*\//g, blank);
  out = out.replace(/(^|[\s;{}()])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));
  return out;
}

function lineOf(text, index) {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

export function loadAllowlist(path = join(SCRIPT_DIR, 'api-allowlist.json')) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function buildMatchers(allow) {
  const dotted = (list) => list.map((e) => e.api.replace(/^new\s+/, '')).filter((a) => /^(Zotero|ZoteroPane)\./.test(a));
  const itemMethodNames = (list) => list.map((e) => e.api.split('.')[1]).filter(Boolean);
  const isLibraryEntry = (e) => e.api.startsWith(LIBRARY_VAR + '.');
  return {
    allowed: new Set(dotted(allow.allowed)),
    testAllowed: new Set(dotted(allow.testOnly || [])),
    // `item.*` / `collection.*` ... entries: method names accepted on the conventional item variables
    itemMethods: new Set(itemMethodNames((allow.itemMethods || []).filter((e) => !isLibraryEntry(e)))),
    // `library.*` entries: members (accessors or methods) accepted on a variable named `library`
    libraryMembers: new Set(itemMethodNames((allow.itemMethods || []).filter(isLibraryEntry))),
    testItemMethods: new Set(itemMethodNames((allow.testOnly || []).filter((e) => /^item\./.test(e.api)))),
    platform: new Set((allow.platform || []).map((e) => (typeof e === 'string' ? e : e.api))),
    platformPending: new Set((allow.platformPending || []).map((e) => (typeof e === 'string' ? e : e.api))),
    forbidden: (allow.forbidden || []).map((f) => ({
      re: new RegExp(f.pattern, /sci-hub/.test(f.pattern) ? 'gi' : 'g'),
      why: f.why,
      pattern: f.pattern,
    })),
  };
}

function covered(path, set) {
  for (const a of set) {
    // the API itself or a member of it, or a namespace that merely leads to an allowed API (Zotero.HTTP)
    if (path === a || path.startsWith(a + '.') || a.startsWith(path + '.')) return true;
  }
  return false;
}

// Platform accesses: `IOUtils.read`, `Services.io.newURI`, `Cc[`, `Components.classes` ...
// (not preceded by a word character, a dot or a slash, so module URLs such as ".../FileUtils.sys.mjs" do not count)
const PLATFORM_ACCESS_RE = /(?<![\w$./])((?:IOUtils|PathUtils|FileUtils|Services|ChromeUtils)(?:\.[A-Za-z_$][\w$]*)+|Components\.classes|Cc(?=\[))|(\.moz(?:GetDataAt|FullPath|ItemCount|SetDataAt))\b/g;

/**
 * @param {{ root?: string, allowlist?: object }} [opts]
 * @returns {{ violations: { file: string, line: number, message: string }[], warnings: string[] }}
 */
export function checkApiDetailed({ root = DEFAULT_ROOT, allowlist } = {}) {
  const allow = allowlist || loadAllowlist();
  const m = buildMatchers(allow);
  const violations = [];
  const pendingUsed = new Map(); // api -> first file:line

  const roots = ['src', 'addon', join('test', 'zotero')].map((r) => join(root, r));
  const files = roots.flatMap((r) => walk(r));

  for (const file of files) {
    const rel = relative(root, file).split(sep).join('/');
    const ext = extOf(file);
    const isTestZotero = rel.startsWith('test/zotero/');
    const text = readFileSync(file, 'utf8');

    if (FORBIDDEN_SCAN_EXT.has(ext)) {
      for (const f of m.forbidden) {
        f.re.lastIndex = 0;
        let hit;
        while ((hit = f.re.exec(text))) {
          violations.push({ file: rel, line: lineOf(text, hit.index), message: `forbidden /${f.pattern}/: ${f.why} (found "${hit[0].slice(0, 60)}")` });
          if (hit[0].length === 0) f.re.lastIndex++;
        }
      }
    }

    const inApiScope = rel.startsWith('src/zotero/') || rel.startsWith('addon/') || isTestZotero;
    if (inApiScope && API_SCAN_EXT.has(ext)) {
      const code = stripComments(text, ext);
      const accessRe = /(?<![\w$])(Zotero|ZoteroPane)((?:\.[A-Za-z_$][\w$]*)+)/g;
      let hit;
      while ((hit = accessRe.exec(code))) {
        const path = hit[1] + hit[2];
        if (covered(path, m.allowed)) continue;
        if (isTestZotero && covered(path, m.testAllowed)) continue;
        violations.push({ file: rel, line: lineOf(code, hit.index), message: `API not in allowlist: ${path}` });
      }
      PLATFORM_ACCESS_RE.lastIndex = 0;
      while ((hit = PLATFORM_ACCESS_RE.exec(code))) {
        const path = hit[1] || hit[2];
        const where = `${rel}:${lineOf(code, hit.index)}`;
        if (covered(path, m.platform)) continue;
        if (covered(path, m.platformPending)) {
          if (!pendingUsed.has(path)) pendingUsed.set(path, where);
          continue;
        }
        violations.push({ file: rel, line: lineOf(code, hit.index), message: `platform API not in allowlist: ${path}` });
      }
      const callRe = new RegExp(`(?<![\\w$.])(${ITEM_VARS.join('|')})\\.([A-Za-z_$][\\w$]*)\\(`, 'g');
      while ((hit = callRe.exec(code))) {
        const name = hit[2];
        if (m.itemMethods.has(name)) continue;
        if (isTestZotero && m.testItemMethods.has(name)) continue;
        violations.push({ file: rel, line: lineOf(code, hit.index), message: `item/collection method not in allowlist: ${hit[1]}.${name}()` });
      }
      const libraryRe = new RegExp(`(?<![\\w$.])${LIBRARY_VAR}\\.([A-Za-z_$][\\w$]*)`, 'g');
      while ((hit = libraryRe.exec(code))) {
        if (m.libraryMembers.has(hit[1])) continue;
        violations.push({ file: rel, line: lineOf(code, hit.index), message: `library member not in allowlist: ${LIBRARY_VAR}.${hit[1]}` });
      }
    }
  }
  const warnings = [];
  if (m.platformPending.size) {
    warnings.push(`platformPending lists ${m.platformPending.size} platform API(s) awaiting leader approval: ${[...m.platformPending].join(', ')}`);
    for (const [api, where] of pendingUsed) warnings.push(`${where}: platform API only allowed provisionally (platformPending): ${api}`);
  }
  return { violations, warnings };
}

/** @returns {{ file: string, line: number, message: string }[]} */
export function checkApi(opts) {
  return checkApiDetailed(opts).violations;
}

function main() {
  const { violations, warnings } = checkApiDetailed();
  for (const w of warnings) console.error('warning: ' + w);
  if (violations.length) {
    for (const v of violations) console.error(`${v.file}:${v.line}: ${v.message}`);
    console.error(`\ncheck-api: ${violations.length} violation(s)`);
    process.exit(1);
  }
  console.log('check-api: no violations');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
