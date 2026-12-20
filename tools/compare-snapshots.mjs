// What changed on Roto between two snapshots (tools/roto-snapshot.ps1): node tools/compare-snapshots.mjs before.txt after.txt

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readKnob, readButton, decodeName } from '../src/protocol.js';
import { PAGE_SIZE } from '../src/model.js';

function load(text) {
  const entries = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map((line) => {
    const [, key, reply] = /^(\d+ (?:name|\d \d+)) (.+)$/.exec(line);
    return [key, reply];
  });
  return new Map(entries);
}

function decode(key, reply) {
  const bytes = Uint8Array.from(reply.split(' '), (x) => parseInt(x, 16));
  if (key.endsWith('name')) return { name: decodeName(bytes.subarray(3, 16)) };
  if (reply === 'FD') return null;
  return (key.split(' ')[1] === '5' ? readKnob : readButton)(bytes, 2, 16).control;
}

/** [{ what, changes: ['colorScheme: 1 → 70', …] }], one per setup name or control that differs. */
export function compare(before, after) {
  const [a, b] = [load(before), load(after)];
  if (a.size !== b.size || !a.size) throw new Error('not two whole snapshots');
  return [...a].filter(([key, reply]) => b.get(key) !== reply).map(([key, reply]) => {
    const [si, kind, ci] = key.split(' ');
    const slot = kind === 'name' ? '' : ` · page ${Math.floor(ci / PAGE_SIZE) + 1} ${kind === '5' ? 'knob' : 'button'} ${ci % PAGE_SIZE + 1}`;
    const [x, y] = [decode(key, reply), decode(key, b.get(key))];
    const show = (v) => JSON.stringify(Array.isArray(v) ? v.slice(0, v.findLastIndex(Boolean) + 1) : v);
    const changes = !x ? ['added'] : !y ? ['cleared'] : Object.keys(x).filter((k) => show(x[k]) !== show(y[k])).map((k) => `${k}: ${show(x[k])} → ${show(y[k])}`);
    return { what: `setup ${Number(si) + 1}${slot}`, changes };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = compare(...process.argv.slice(2, 4).map((f) => readFileSync(f, 'utf8')));
  for (const { what, changes } of found) console.log(`${what} · ${changes.join(' · ')}`);
  console.log(`${found.length} differences`);
}
