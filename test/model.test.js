import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultKnob, defaultButton, emptySetup, KNOB_KEYS, BUTTON_KEYS, pageOf, valueMax, KNOB_MODE, nameBytes,
} from '../src/model.js';
import { sampleSetup } from '../src/sample.js';

test('default knob: ROTO-SETUP defaults, keys in file order', () => {
  const k = defaultKnob(4);
  assert.deepEqual(Object.keys(k), KNOB_KEYS);
  assert.equal(k.controlIndex, 4);
  assert.equal(k.controlName, 'KNOB 5');
  assert.equal(k.maxValue, 127);
  assert.equal(k.hapticIndent1, 255);
  assert.equal(k.stepNames.length, 16);
});

test('default button: ROTO-SETUP defaults, keys in file order', () => {
  const b = defaultButton(0);
  assert.deepEqual(Object.keys(b), BUTTON_KEYS);
  assert.equal(b.controlName, 'BUTTON 1');
  assert.equal(b.nrpnAddress, 65535);
  assert.equal(b.ledOnColor, 14);
  assert.equal(b.ledOffColor, 70);
});

test('empty setup', () => {
  const s = emptySetup(8);
  assert.equal(s.name, 'SETUP 09');
  assert.equal(s.knobs.length, 32);
  assert.ok(s.knobs.every((k) => k === null));
  assert.ok(s.buttons.every((b) => b === null));
});

test('helpers', () => {
  assert.equal(pageOf(0), 0);
  assert.equal(pageOf(31), 3);
  assert.equal(valueMax(KNOB_MODE.CC14), 16383);
  assert.equal(valueMax(KNOB_MODE.CC7), 127);
  assert.equal(nameBytes('densit é'), 9);
});

test('sample setup: keys in file order, names within 12 bytes', () => {
  const s = sampleSetup();
  for (const k of s.knobs.filter(Boolean)) assert.deepEqual(Object.keys(k), KNOB_KEYS);
  for (const b of s.buttons.filter(Boolean)) assert.deepEqual(Object.keys(b), BUTTON_KEYS);
  for (const c of [...s.knobs, ...s.buttons].filter(Boolean)) {
    assert.ok(nameBytes(c.controlName) <= 12, c.controlName);
    assert.equal(c.stepNames.length, 16);
  }
});
