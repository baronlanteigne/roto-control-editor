import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distribute, choices } from '../src/distribute.js';
import { usedIn } from '../src/bulk.js';
import { ALL_SLOTS, slotsBetween } from '../src/selection.js';
import { emptySetup, defaultKnob, defaultButton, KNOB_MODE, BUTTON_MODE } from '../src/model.js';

const k = (index) => ({ kind: 'knobs', index });
const b = (index) => ({ kind: 'buttons', index });
function full() {
  const s = emptySetup(0);
  for (let i = 0; i < 32; i++) {
    s.knobs[i] = defaultKnob(i);
    s.buttons[i] = defaultButton(i);
  }
  return s;
}
const given = (r) => r.given.map((g) => `${g.kind[0]}${g.index}=${g.n}`).join(' ');

test('a run from start, by step', () => {
  const r = distribute(full(), slotsBetween(k(0), k(3)), { what: 'cc', start: 20, step: 2 });
  assert.equal(given(r), 'k0=20 k1=22 k2=24 k3=26');
  assert.deepEqual(r.changes.map((c) => c.control.controlParam), [20, 22, 24, 26]);
});

test('orders: rows, kinds, columns', () => {
  const slots = [k(0), k(1), b(0), b(1), k(8), b(8)];
  const run = (order) => given(distribute(full(), slots, { what: 'cc', start: 1, order }));
  assert.equal(run('rows'), 'k0=1 k1=2 b0=3 b1=4 k8=5 b8=6');
  assert.equal(run('kinds'), 'k0=1 k1=2 k8=3 b0=4 b1=5 b8=6');
  assert.equal(run('columns'), 'k0=1 b0=2 k8=3 b8=4 k1=5 b1=6');
});

test('CCs other controls have on the channel are skipped, or counted when allowed', () => {
  const s = full();
  s.buttons[5].controlParam = 21;
  s.buttons[6].controlParam = 22;
  s.buttons[6].controlChannel = 2;   // another channel: no matter
  assert.equal(given(distribute(s, [k(0), k(1), k(2)], { what: 'cc', start: 20 })), 'k0=20 k1=22 k2=23');
  const r = distribute(s, [k(0), k(1)], { what: 'cc', start: 20, skipUsed: false });
  assert.equal(given(r), 'k0=20 k1=21');
  assert.equal(r.shared, 1);
});

test('fine CCs take n and n + 32, both free, up to 31', () => {
  const s = full();
  for (const i of [0, 1, 2]) s.knobs[i].controlMode = KNOB_MODE.CC14;
  s.knobs[9].controlParam = 33;
  const r = distribute(s, [k(0), k(1), k(2), k(3)], { what: 'cc', start: 1 });
  assert.equal(given(r), 'k0=2 k1=3 k2=4 k3=5');   // 1 would need 33, which knob 10 has
  const end = distribute(s, [k(0), k(1)], { what: 'cc', start: 31 });
  assert.equal(given(end), 'k0=31');
  assert.deepEqual(end.ranOut, [k(1)]);
  assert.equal(end.changes.length, 1);
});

test('each MIDI channel counts from start; numbers never repeat on one channel', () => {
  const s = full();
  s.knobs[1].controlChannel = s.knobs[3].controlChannel = 8;
  assert.equal(given(distribute(s, slotsBetween(k(0), k(3)), { what: 'cc', start: 10 })), 'k0=10 k1=10 k2=11 k3=11');
});

test('only those that send it: notes, NRPN; the others are left and counted', () => {
  const s = full();
  s.buttons[0].controlMode = s.buttons[1].controlMode = BUTTON_MODE.NOTE;
  s.knobs[0].controlMode = KNOB_MODE.NRPN14;
  const slots = [k(0), k(1), b(0), b(1)];
  assert.deepEqual(choices(usedIn(s, slots)), ['cc', 'nrpn', 'note', 'controlChannel']);
  const notes = distribute(s, slots, { what: 'note', start: 36 });
  assert.equal(given(notes), 'b0=36 b1=37');
  assert.equal(notes.other, 2);
  assert.deepEqual(distribute(s, slots, { what: 'nrpn', start: 1200 }).changes.map((c) => c.control.nrpnAddress), [1200]);
});

test('channels run up to 16; CCs that mean something else are reported', () => {
  const r = distribute(full(), slotsBetween(k(0), k(3)), { what: 'controlChannel', start: 14 });
  assert.deepEqual(r.changes.map((c) => c.control.controlChannel), [14, 15, 16]);
  assert.deepEqual(r.ranOut, [k(3)]);
  assert.deepEqual(distribute(full(), [k(0), k(1)], { what: 'cc', start: 119, skipUsed: false }).reserved, [120]);
});

test('a whole setup: 64 controls, 64 numbers, none twice', () => {
  const r = distribute(full(), ALL_SLOTS, { what: 'cc', start: 33 });
  assert.equal(new Set(r.given.map((g) => g.n)).size, 64);
  assert.equal(r.ranOut.length, 0);
});
