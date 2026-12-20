import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MidiReader, TouchPicker, senders } from '../src/midi.js';
import { emptySetup, defaultKnob, defaultButton, KNOB_MODE, BUTTON_MODE } from '../src/model.js';

const k = (index) => ({ kind: 'knobs', index });
const b = (index) => ({ kind: 'buttons', index });
function setup() {
  const s = emptySetup(0);
  s.knobs[0] = { ...defaultKnob(0), controlParam: 20 };
  s.knobs[1] = { ...defaultKnob(1), controlParam: 2, controlMode: KNOB_MODE.CC14, maxValue: 16383 };
  s.knobs[2] = { ...defaultKnob(2), controlParam: 34 };                       // knob 2's LSB number
  s.knobs[3] = { ...defaultKnob(3), controlMode: KNOB_MODE.NRPN14, nrpnAddress: 1200, controlChannel: 2 };
  s.knobs[8] = { ...defaultKnob(8), controlParam: 20 };                       // page 2, same CC as knob 1
  s.buttons[0] = { ...defaultButton(0), controlParam: 20 };                   // same CC as knob 1
  s.buttons[1] = { ...defaultButton(1), controlParam: 36, controlMode: BUTTON_MODE.NOTE, controlChannel: 10 };
  s.buttons[2] = { ...defaultButton(2), controlParam: 5, controlMode: BUTTON_MODE.PROGRAM };
  return s;
}

test('a knob, a note, a program: found on the page Roto shows', () => {
  const p = new TouchPicker();
  assert.deepEqual(p.pick(setup(), 0, [0xb0, 20, 64], 0), [k(0)]);
  assert.deepEqual(p.pick(setup(), 1, [0xb0, 20, 64], 1000), [k(8)]);
  assert.deepEqual(p.pick(setup(), 0, [0x99, 36, 127], 2000), [b(1)]);
  assert.deepEqual(p.pick(setup(), 0, [0xc0, 5], 3000), [b(2)]);
  assert.equal(p.pick(setup(), 0, [0xb1, 20, 64], 4000), null);   // another channel
  assert.equal(p.pick(setup(), 0, [0xf8], 5000), null);           // clock
  assert.deepEqual(senders(setup(), null, new MidiReader().read([0xb0, 20, 64])), [k(0), k(8)]);   // page not known
});

test('a knob and a button on one CC: a value the button can\'t send means the knob, for the whole turn', () => {
  const p = new TouchPicker();
  assert.deepEqual(p.pick(setup(), 0, [0xb0, 20, 126], 0), [k(0)]);
  assert.equal(p.pick(setup(), 0, [0xb0, 20, 127], 20), null);
  assert.deepEqual(p.pick(setup(), 0, [0xb0, 20, 127], 1000), [k(0), b(0)]);   // on its own: could be either
  assert.deepEqual(p.pick(setup(), 0, [0xb0, 20, 126], 1020), [k(0)]);
});

test('a fine CC: its LSB doesn\'t pick the knob on that number', () => {
  const p = new TouchPicker();
  assert.deepEqual(p.pick(setup(), 0, [0xb0, 2, 10], 0), [k(1)]);
  assert.equal(p.pick(setup(), 0, [0xb0, 34, 99], 1), null);
});

test('NRPN: the address, then the data', () => {
  const p = new TouchPicker();
  assert.equal(p.pick(setup(), 0, [0xb1, 99, 9], 0), null);
  assert.equal(p.pick(setup(), 0, [0xb1, 98, 48], 0), null);
  assert.deepEqual(p.pick(setup(), 0, [0xb1, 6, 1], 0), [k(3)]);
  assert.equal(p.pick(setup(), 0, [0xb1, 38, 1], 1), null);   // the same turn
});

test('as Roto sent them (captured 2026-12-19, fw 4.0.0): one pick per gesture', () => {
  const s = emptySetup(0);
  const fine = { controlMode: KNOB_MODE.CC14, maxValue: 16383 };
  s.knobs[0] = { ...defaultKnob(0), ...fine, controlChannel: 14, controlParam: 0 };
  s.knobs[1] = { ...defaultKnob(1), ...fine, controlChannel: 8, controlParam: 14, hapticMode: 1, hapticSteps: 8 };
  s.knobs[2] = { ...defaultKnob(2), controlChannel: 8, controlParam: 46 };   // not captured: on knob 2's LSB
  s.buttons[0] = { ...defaultButton(0), controlChannel: 5, controlParam: 0 };
  s.buttons[1] = { ...defaultButton(1), controlChannel: 5, controlParam: 36, controlMode: BUTTON_MODE.NOTE };
  const log = [
    [36788, 'b4 00 7f'], [36919, 'b4 00 00'],                                             // a button, pressed and released
    [42387, '94 24 7f'], [42490, '84 24 00'],                                             // a note button
    [60172, 'bd 00 02'], [60173, 'bd 20 0a'], [60182, 'bd 00 02'], [60183, 'bd 20 7d'],   // a fine CC turned
    [80615, 'b7 0e 6d'], [80615, 'b7 2e 5a'], [80902, 'b7 0e 24'], [80902, 'b7 2e 48'],   // steps on a fine CC
    [81293, 'b7 0e 36'], [81293, 'b7 2e 6d'],                                             // a slower step: picked again
  ];
  const p = new TouchPicker();
  const picks = log.map(([at, hex]) => p.pick(s, 0, hex.split(' ').map((x) => parseInt(x, 16)), at)).filter(Boolean);
  assert.deepEqual(picks, [[b(0)], [b(1)], [k(0)], [k(1)], [k(1)]]);
});
