import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Selection, ALL_SLOTS, slotAt, rowOf, colOf } from '../src/selection.js';

const k = (index) => ({ kind: 'knobs', index });
const b = (index) => ({ kind: 'buttons', index });
const short = (s) => s.slots.map((x) => `${x.kind[0]}${x.index}`).join(' ');

test('slots and grid places: page 1 knobs, page 1 buttons, page 2 knobs, …', () => {
  assert.equal(ALL_SLOTS.length, 64);
  assert.deepEqual([ALL_SLOTS[0], ALL_SLOTS[8], ALL_SLOTS[16], ALL_SLOTS[63]], [k(0), b(0), k(8), b(31)]);
  for (const s of ALL_SLOTS) assert.deepEqual(slotAt(rowOf(s), colOf(s)), s);
});

test('click, Ctrl+click in and out, never empty', () => {
  const s = new Selection();
  assert.equal(short(s), 'k0');
  s.click(k(3));
  s.click(b(1), { ctrl: true });
  assert.equal(short(s), 'k3 b1');
  assert.deepEqual(s.lead, b(1));
  s.click(b(1), { ctrl: true });   // out: the lead goes to one still selected
  assert.equal(short(s), 'k3');
  assert.deepEqual(s.lead, k(3));
  s.click(k(3), { ctrl: true });
  assert.equal(short(s), 'k3');
});

test('Shift+click: a run of the same kind; a block when the kinds differ; from the same anchor', () => {
  const s = new Selection();
  s.click(k(6));
  s.click(k(9), { shift: true });
  assert.equal(short(s), 'k6 k7 k8 k9');
  s.click(k(5), { shift: true });
  assert.equal(short(s), 'k5 k6');
  s.click(b(7), { shift: true });
  assert.equal(short(s), 'k6 k7 b6 b7');
});

test('all, one kind only, back to one', () => {
  const s = new Selection();
  s.click(b(4));
  s.all();
  assert.equal(s.size, 64);
  s.only('buttons');
  assert.equal(s.size, 32);
  assert.deepEqual(s.lead, b(4));
  s.only('knobs');   // none: nothing changes
  assert.equal(s.size, 32);
  s.one();
  assert.equal(short(s), 'b4');
});

test('arrows move from the lead and stop at the edges; with Shift they extend', () => {
  const s = new Selection();
  s.move('ArrowLeft');
  assert.equal(short(s), 'k0');
  s.move('ArrowDown');
  assert.equal(short(s), 'b0');
  s.move('ArrowDown');
  assert.equal(short(s), 'k8');
  s.move('ArrowRight', { shift: true });
  s.move('ArrowRight', { shift: true });
  assert.equal(short(s), 'k8 k9 k10');
  s.move('ArrowLeft', { shift: true });
  assert.equal(short(s), 'k8 k9');
});
