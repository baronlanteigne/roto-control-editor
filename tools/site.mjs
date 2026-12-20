// Builds the public site: node tools/site.mjs <version> [folder]. index.html at the root; its scripts and styles in a folder
// named after the version, so a browser never runs a new page with an older script it kept.

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

export function buildSite(version, out) {
  if (!/^[\w.-]+$/.test(version)) throw new Error(`"${version}" can't be a folder name`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const dir of ['src', 'ui']) cpSync(join(ROOT, dir), join(out, version, dir), { recursive: true, filter: (f) => !f.endsWith('desktop.ini') });
  for (const file of ['LICENSE', 'NOTICE']) cpSync(join(ROOT, file), join(out, file));
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const moved = html.replace(/(href|src)="ui\//g, `$1="${version}/ui/`);
  if (moved.split(`"${version}/ui/`).length !== 3) throw new Error('index.html should load one style sheet and one script from ui/');
  writeFileSync(join(out, 'index.html'), moved);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) buildSite(process.argv[2] ?? 'dev', process.argv[3] ?? join(ROOT, '_site'));
