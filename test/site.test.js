import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildSite } from '../tools/site.mjs';

test('the site: every file the page and its modules ask for is there', () => {
  const out = mkdtempSync(join(tmpdir(), 'roto-site-'));
  try {
    buildSite('abc123', out);
    assert.deepEqual(readdirSync(out).sort(), ['LICENSE', 'NOTICE', 'abc123', 'index.html']);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const files = [...html.matchAll(/(?:href|src)="([^":]+)"/g)].map((m) => join(out, m[1]));
    const seen = new Set();
    while (files.length) {
      const file = files.pop();
      if (seen.has(file)) continue;
      seen.add(file);
      assert.ok(existsSync(file), file);
      if (file.endsWith('.js')) for (const [, path] of readFileSync(file, 'utf8').matchAll(/from '(\.[^']+)'/g)) files.push(resolve(dirname(file), path));
    }
    assert.ok(seen.size > 25, `${seen.size} files`);
    assert.throws(() => buildSite('../x', out), /folder name/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
