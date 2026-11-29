#!/usr/bin/env node
// Builds build/addon/, build/fulltext-plus-<version>.xpi and build/smoke.js + build/seed.js (DESIGN §10.2).
//   node scripts/build.mjs                       build the add-on and zip it with the system `zip`
//   node scripts/build.mjs --proxy <profileDir>  also write <profileDir>/extensions/<addon id> pointing at build/addon
//                                                (Zotero's development "proxy file"; restart the test profile with -purgecaches)
//   --build-id <8 hex digits>                    fixed chrome package suffix (default: random)
//   --update-url <https URL>                     manifest update_url of this build (release builds point it at
//                                                updates.json of the latest GitHub release; default: inert localhost)

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(SCRIPT_DIR, '..');
export const ADDON_ID = 'fulltext-plus@fulltext-plus.local';
const BUILD_ID_TOKEN = '__BUILD_ID__';

function removeStray(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === '.DS_Store') rmSync(p, { force: true });
    else if (statSync(p).isDirectory()) removeStray(p);
  }
}

/**
 * @param {{ root?: string, outDir?: string, buildId?: string, proxyDir?: string, zip?: boolean, updateURL?: string }} [opts]
 * @returns {{ addonDir: string, xpi: string|null, version: string, buildId: string, helpers: string[] }}
 */
export function build({ root = DEFAULT_ROOT, outDir, buildId, proxyDir, zip = true, updateURL } = {}) {
  if (updateURL !== undefined && !/^https:\/\/[^\s]+$/.test(updateURL)) throw new Error('--update-url must be an https URL: ' + updateURL);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const version = pkg.version;
  if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.-]+)?$/.test(version)) throw new Error('package.json version is not a valid add-on version: ' + version);
  buildId = buildId || randomBytes(4).toString('hex');
  if (!/^[0-9a-f]{8}$/.test(buildId)) throw new Error('build id must be 8 lowercase hex digits');

  const out = outDir || join(root, 'build');
  const addonDir = join(out, 'addon');
  rmSync(addonDir, { recursive: true, force: true });
  mkdirSync(addonDir, { recursive: true });

  cpSync(join(root, 'addon'), addonDir, { recursive: true });
  cpSync(join(root, 'src'), join(addonDir, 'content', 'src'), { recursive: true });
  removeStray(addonDir);

  // manifest version
  const manifestPath = join(addonDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  manifest.version = version;
  if (updateURL) manifest.applications.zotero.update_url = updateURL;
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');

  // chrome package suffix
  const bootstrapPath = join(addonDir, 'bootstrap.js');
  const bootstrap = readFileSync(bootstrapPath, 'utf8');
  if (!bootstrap.includes(BUILD_ID_TOKEN)) throw new Error('bootstrap.js does not contain the build-id placeholder');
  writeFileSync(bootstrapPath, bootstrap.split(BUILD_ID_TOKEN).join(buildId));

  // In-Zotero helper scripts with the build id filled in (paste them into Tools > Developer > Run JavaScript)
  // (only when the test scripts are present; they are not part of the published sources)
  const helpers = [];
  for (const name of ['smoke.js', 'seed.js']) {
    const src = join(root, 'test', 'zotero', name);
    if (!existsSync(src)) continue;
    const text = readFileSync(src, 'utf8');
    writeFileSync(join(out, name), text.split(BUILD_ID_TOKEN).join(buildId));
    helpers.push(name);
  }

  let xpi = null;
  if (zip) {
    const probe = spawnSync('zip', ['-v'], { encoding: 'utf8' });
    if (probe.error || probe.status !== 0) {
      throw new Error('The system "zip" command is required to create the .xpi (macOS and most Linux systems ship it). Install zip and run the build again.');
    }
    xpi = join(out, `fulltext-plus-${version}.xpi`);
    rmSync(xpi, { force: true });
    const res = spawnSync('zip', ['-r', '-X', '-q', xpi, '.', '-x', '*.DS_Store'], { cwd: addonDir, encoding: 'utf8' });
    if (res.status !== 0) throw new Error('zip failed: ' + (res.stderr || res.stdout));
  }

  if (proxyDir) {
    const extDir = join(resolve(proxyDir), 'extensions');
    mkdirSync(extDir, { recursive: true });
    // Gecko reads the proxy file with nsILineInputStream.readLine (gre:modules/addons/XPIProvider.sys.mjs:1132),
    // which yields bytes, not UTF-8. A non-ASCII path (e.g. a folder with a Chinese name) no longer exists after that, and
    // the pointer is deleted as stale (:1199-1208). So point at an ASCII-only symlink inside the profile instead.
    let target = resolve(addonDir);
    if (/[^\x20-\x7e]/.test(target)) {
      const link = join(resolve(proxyDir), 'fulltext-plus-dev-addon');
      if (/[^\x20-\x7e]/.test(link)) throw new Error('profile path must be ASCII for the proxy file: ' + link);
      rmSync(link, { force: true, recursive: false });
      symlinkSync(target, link, 'dir');
      target = link;
    }
    writeFileSync(join(extDir, ADDON_ID), target);
  }

  return { addonDir, xpi, version, buildId, helpers };
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--proxy') opts.proxyDir = argv[++i];
    else if (a === '--build-id') opts.buildId = argv[++i];
    else if (a === '--out') opts.outDir = resolve(argv[++i]);
    else if (a === '--update-url') opts.updateURL = argv[++i] ?? '';
    else throw new Error('unknown argument: ' + a);
  }
  if ('proxyDir' in opts && !opts.proxyDir) throw new Error('--proxy needs a profile directory');
  return opts;
}

function main() {
  const r = build(parseArgs(process.argv.slice(2)));
  console.log(`built ${r.xpi} (version ${r.version}, build ${r.buildId})`);
  console.log(`add-on directory: ${r.addonDir}`);
  if (r.helpers.includes('smoke.js')) console.log(`smoke test: ${join(dirname(r.addonDir), 'smoke.js')} (build id ${r.buildId} filled in)`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (e) { console.error(String(e.message || e)); process.exit(1); }
}
