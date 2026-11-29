#!/usr/bin/env node
// Writes the update manifest (updates.json) that Zotero polls through the add-on's update_url.
//   node scripts/update-manifest.mjs --xpi <file.xpi> --link <https download URL of that xpi> [--out updates.json]
//
// id, version and the Zotero version range are read from manifest.json inside the xpi, so the manifest always
// describes exactly the package it points at. Format: Zotero's AddonUpdateChecker (gre:modules/addons/
// AddonUpdateChecker.sys.mjs) reads addons.<id>.updates[] with version, update_link, update_hash and
// applications.zotero.{strict_min_version, strict_max_version}.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

/** Reads manifest.json from an xpi with the system `unzip`. */
export function readXpiManifest(xpiPath) {
  const res = spawnSync('unzip', ['-p', xpiPath, 'manifest.json'], { encoding: 'utf8' });
  if (res.error || res.status !== 0) throw new Error('cannot read manifest.json from ' + xpiPath + ': ' + (res.stderr || res.error));
  return JSON.parse(res.stdout);
}

/**
 * @param {{ manifest: object, link: string, sha256: string }} p
 * @returns {object} the update manifest
 */
export function makeUpdateManifest({ manifest, link, sha256 }) {
  const z = manifest?.applications?.zotero || {};
  if (!z.id) throw new Error('manifest has no applications.zotero.id');
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version || '')) throw new Error('manifest version is not X.Y.Z: ' + manifest.version);
  if (!/^https:\/\/\S+\.xpi$/.test(link || '')) throw new Error('--link must be an https URL of an .xpi: ' + link);
  if (!/^[0-9a-f]{64}$/.test(sha256 || '')) throw new Error('sha256 must be 64 hex digits');
  const app = {};
  if (z.strict_min_version) app.strict_min_version = z.strict_min_version;
  if (z.strict_max_version) app.strict_max_version = z.strict_max_version;
  return {
    addons: {
      [z.id]: {
        updates: [{
          version: manifest.version,
          update_link: link,
          update_hash: 'sha256:' + sha256,
          applications: { zotero: app },
        }],
      },
    },
  };
}

function parseArgs(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--xpi') o.xpi = argv[++i];
    else if (a === '--link') o.link = argv[++i];
    else if (a === '--out') o.out = argv[++i];
    else throw new Error('unknown argument: ' + a);
  }
  if (!o.xpi || !o.link) throw new Error('usage: update-manifest.mjs --xpi <file.xpi> --link <https URL> [--out updates.json]');
  return o;
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const sha256 = createHash('sha256').update(readFileSync(o.xpi)).digest('hex');
  const json = makeUpdateManifest({ manifest: readXpiManifest(o.xpi), link: o.link, sha256 });
  const out = resolve(o.out || 'updates.json');
  writeFileSync(out, JSON.stringify(json, null, 2) + '\n');
  console.log(`wrote ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(); } catch (e) { console.error(String(e.message || e)); process.exit(1); }
}
