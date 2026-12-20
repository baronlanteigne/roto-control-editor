import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usedIn, sharedFields, setShared, clearSlots, fillUnused, channelsOf, newControl, copySlots, paste } from '../src/bulk.js';
import { ALL_SLOTS } from '../src/selection.js';
import { emptySetup, defaultKnob, defaultButton, KNOB_MODE, KNOB_TYPE, BUTTON_MODE } from '../src/model.js';
import { setField } from '../src/fields.js';
import { sampleSetup } from '../src/sample.js';

const k = (index) => ({ kind: 'knobs', index });
const b = (index) => ({ kind: 'buttons', index });
function setup() {
  const s = emptySetup(0);
  for (const i of [0, 1, 2]) s.knobs[i] = { ...defaultKnob(i), controlParam: 10 + i };
  for (const i of [0, 1]) s.buttons[i] = { ...defaultButton(i), controlParam: 20 + i };
  return s;
}
const shared = (s, slots) => Object.fromEntries(sharedFields(usedIn(s, slots)).map((f) => [f.field.key, f.value]));

test('shared fields: the same value, or undefined where they differ; unused slots don\'t count', () => {
  const s = setup();
  s.knobs[1].controlChannel = 5;
  const f = shared(s, [k(0), k(1), k(9)]);
  assert.equal(f.controlMode, KNOB_MODE.CC7);
  assert.equal(f.controlChannel, undefined);
  assert.ok('controlChannel' in f);
  assert.ok(!('stepNames' in f));
  assert.deepEqual(sharedFields(usedIn(s, [k(9)])), []);
});

test('knobs and buttons share only what means the same on both', () => {
  const s = setup();
  assert.deepEqual(Object.keys(shared(s, [k(0), b(0)])), ['controlName', 'colorScheme', 'controlChannel', 'controlParam']);
  s.buttons[0] = setField('buttons', s.buttons[0], 'controlMode', BUTTON_MODE.NOTE);   // its number is a note now
  assert.deepEqual(Object.keys(shared(s, [k(0), b(0)])), ['controlName', 'colorScheme', 'controlChannel']);
  s.knobs[1] = setField('knobs', s.knobs[1], 'controlMode', KNOB_MODE.CC14);           // CC MSB isn't CC
  assert.ok(!('controlParam' in shared(s, [k(0), k(1)])));
});

test('a shared edit: each control clamps to its own range, which is the widest one here', () => {
  const s = setup();
  s.knobs[1] = setField('knobs', s.knobs[1], 'controlMode', KNOB_MODE.NRPN14);
  const items = usedIn(s, [k(0), k(1)]);
  assert.deepEqual(sharedFields(items).find((f) => f.field.key === 'maxValue').range, [0, 16383]);
  assert.deepEqual(setShared(items, 'maxValue', 9000).map((c) => c.control.maxValue), [127, 9000]);
  assert.deepEqual(setShared(items, 'hapticMode', KNOB_TYPE.STEP).map((c) => c.control.hapticSteps), [2, 2]);
  assert.equal(s.knobs[0].maxValue, 127);   // the setup itself is untouched
});

test('clear: the used slots only', () => {
  assert.deepEqual(clearSlots(setup(), [k(0), k(9), b(1)]), [{ ...k(0), control: null }, { ...b(1), control: null }]);
});

test('fill: a new control in each unused slot, on the main channel; those in use are left alone', () => {
  const s = setup();
  for (const { control } of usedIn(s, ALL_SLOTS)) control.controlChannel = 8;
  const changes = fillUnused(s, [k(2), k(3), b(1), b(2)]);
  assert.deepEqual(changes.map((c) => [c.kind, c.index, c.control.controlName, c.control.controlChannel]), [['knobs', 3, 'KNOB 4', 8], ['buttons', 2, 'BUTTON 3', 8]]);
});

test('channels of a setup, the most used first; a new control takes that one', () => {
  const s = setup();
  assert.deepEqual(channelsOf(emptySetup(0)), []);
  assert.equal(newControl(emptySetup(0), 'knobs', 4).controlChannel, 1);
  for (const c of [s.knobs[0], s.knobs[1], s.buttons[0]]) c.controlChannel = 8;
  assert.deepEqual(channelsOf(s), [8, 1]);
  assert.equal(newControl(s, 'buttons', 4).controlChannel, 8);
});

test('paste one: onto every selected slot of its kind', () => {
  const clip = copySlots(setup(), [k(1)]);
  const { changes, left } = paste(clip, [k(4), k(30), b(4)]);
  assert.equal(left, 0);
  assert.deepEqual(changes.map((c) => [c.kind, c.index, c.control.controlIndex, c.control.controlParam]), [['knobs', 4, 4, 11], ['knobs', 30, 30, 11]]);
  assert.deepEqual(paste(clip, [b(4)]), { changes: [], left: 1 });
});

test('paste several: the same arrangement from the lowest position selected; what doesn\'t fit is counted', () => {
  const clip = copySlots(setup(), [k(0), k(1), k(2), b(0), b(1)]);
  assert.deepEqual(paste(clip, [b(8)]).changes.map((c) => `${c.kind[0]}${c.index}`), ['k8', 'k9', 'k10', 'b8', 'b9']);
  const end = paste(clip, [k(30)]);
  assert.deepEqual(end.changes.map((c) => `${c.kind[0]}${c.index}`), ['k30', 'k31', 'b30', 'b31']);
  assert.equal(end.left, 1);
  assert.equal(copySlots(setup(), [k(20)]), null);
});

test('a whole setup copied pastes back in place, with its first positions unused too', () => {
  const s = sampleSetup();
  s.knobs[0] = s.buttons[0] = null;
  const { changes, left } = paste(copySlots(s, ALL_SLOTS), ALL_SLOTS);
  assert.equal(left, 0);
  for (const c of changes) assert.deepEqual(c.control, s[c.kind][c.index]);
  changes[0].control.controlName = 'changed';
  assert.notEqual(s[changes[0].kind][changes[0].index].controlName, 'changed');   // a copy
});
