import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELDS, applies, checkControl, setField, stepLimit, summary, noteName } from '../src/fields.js';
import { defaultKnob, defaultButton, clampName, KNOB_MODE, KNOB_TYPE, BUTTON_MODE, BUTTON_TYPE, NO_BANK } from '../src/model.js';
import { sampleSetup } from '../src/sample.js';
import { setupFiles } from './local-files.js';

const KINDS = ['knobs', 'buttons'];

test('defaults and the sample pass the checks', () => {
  assert.deepEqual(checkControl('knobs', defaultKnob(0)), []);
  assert.deepEqual(checkControl('buttons', defaultButton(0)), []);
  const s = sampleSetup();
  for (const kind of KINDS) for (const c of s[kind]) if (c) assert.deepEqual(checkControl(kind, c), [], c.controlName);
});

test('every control in ROTO-SETUP files passes the checks', () => {
  for (const { name, text } of setupFiles()) {
    const j = JSON.parse(text);
    if (j.type !== 'MIDI') continue;
    for (const kind of KINDS) for (const c of j[kind]) assert.deepEqual(checkControl(kind, c), [], `${name} ${kind} ${c.controlIndex}`);
  }
});

test('the checks: fields that apply keep to their range; the others only have to fit the wire', () => {
  const k = (fields) => checkControl('knobs', { ...defaultKnob(0), ...fields });
  const b = (fields) => checkControl('buttons', { ...defaultButton(0), ...fields });
  assert.deepEqual(k({ controlChannel: 0 }), ['controlChannel 0 isn\'t 1–16']);
  assert.deepEqual(k({ controlMode: 7 }), ['controlMode 7 isn\'t one of 0, 1, 2, 3']);
  assert.deepEqual(k({ controlMode: KNOB_MODE.CC14, controlParam: 40, maxValue: 16383 }), ['controlParam 40 isn\'t 0–31']);
  assert.deepEqual(k({ maxValue: 200 }), ['maxValue 200 isn\'t 0–127']);
  assert.deepEqual(k({ hapticIndent1: 200 }), ['hapticIndent1 200 isn\'t 0–127']);
  assert.deepEqual(k({ hapticMode: KNOB_TYPE.STEP, hapticSteps: 1 }), ['hapticSteps 1 isn\'t 2–16']);
  assert.deepEqual(k({ nrpnAddress: 70000 }), ['nrpnAddress 70000 doesn\'t fit 0–65535']);
  assert.deepEqual(k({ controlName: 'thirteen byte' }), ['controlName "thirteen byte" isn\'t a name of up to 12 bytes']);
  assert.equal(k({ stepNames: ['a'] }).length, 1);
  assert.deepEqual(k({ controlChannel: undefined }), ['controlChannel undefined doesn\'t fit 0–255']);
  assert.deepEqual(b({ controlMode: BUTTON_MODE.PROGRAM, nrpnAddress: 20000 }), ['nrpnAddress 20000 isn\'t 0–16383']);
  assert.deepEqual(b({ controlMode: BUTTON_MODE.PROGRAM, nrpnAddress: NO_BANK }), []);
  assert.deepEqual(b({ hapticMode: BUTTON_TYPE.TOGGLE, hapticSteps: 0 }), []);
});

test('setField clamps to the range, cuts names to 12 bytes, and returns a new control', () => {
  const k = defaultKnob(0);
  assert.equal(setField('knobs', k, 'controlChannel', 20).controlChannel, 16);
  assert.equal(k.controlChannel, 1);
  assert.equal(setField('knobs', k, 'controlName', 'ééééééé').controlName, 'éééééé');
  assert.equal(clampName('a\0b'), 'ab');
  assert.throws(() => setField('knobs', k, 'controlMode', 9), RangeError);
  assert.throws(() => setField('knobs', k, 'nope', 1), TypeError);
});

test('knob mode: coarse ↔ fine rescales min / max as stock does; CC MSB stays 0–31; NRPN address only for NRPN', () => {
  const k = { ...defaultKnob(0), controlParam: 40, minValue: 64 };
  const fine = setField('knobs', k, 'controlMode', KNOB_MODE.CC14);
  assert.deepEqual([fine.minValue, fine.maxValue, fine.controlParam], [8256, 16383, 0]);
  const back = setField('knobs', fine, 'controlMode', KNOB_MODE.CC7);
  assert.deepEqual([back.minValue, back.maxValue], [64, 127]);
  const nrpn = setField('knobs', setField('knobs', k, 'controlMode', KNOB_MODE.NRPN7), 'nrpnAddress', 300);
  assert.equal(nrpn.nrpnAddress, 300);
  assert.equal(setField('knobs', nrpn, 'controlMode', KNOB_MODE.CC7).nrpnAddress, 0);
});

test('knob type: steps come and go; names past the step count are blanked', () => {
  const step = setField('knobs', defaultKnob(0), 'hapticMode', KNOB_TYPE.STEP);
  assert.equal(step.hapticSteps, 2);
  const four = setField('knobs', setField('knobs', step, 'hapticSteps', 4), 'stepNames', ['a', 'b', 'c', 'd']);
  assert.deepEqual(four.stepNames.slice(0, 5), ['a', 'b', 'c', 'd', '']);
  assert.equal(four.stepNames.length, 16);
  assert.deepEqual(setField('knobs', four, 'hapticSteps', 2).stepNames.slice(0, 3), ['a', 'b', '']);
  const plain = setField('knobs', four, 'hapticMode', KNOB_TYPE.KNOB);
  assert.equal(plain.hapticSteps, 0);
  assert.ok(plain.stepNames.every((n) => n === ''));
  assert.equal(setField('knobs', four, 'maxValue', 2).hapticSteps, 3);   // one step per value: 0, 1, 2
});

test('button mode and type: a bank only for program change, steps only for toggles', () => {
  const pc = setField('buttons', setField('buttons', defaultButton(0), 'controlMode', BUTTON_MODE.PROGRAM), 'nrpnAddress', 3);
  assert.equal(pc.nrpnAddress, 3);
  assert.equal(setField('buttons', pc, 'controlMode', BUTTON_MODE.NOTE).nrpnAddress, NO_BANK);
  const toggle = setField('buttons', defaultButton(0), 'hapticMode', BUTTON_TYPE.TOGGLE);
  assert.equal(toggle.hapticSteps, 2);
  assert.equal(setField('buttons', toggle, 'hapticMode', BUTTON_TYPE.PUSH).hapticSteps, 0);
  assert.equal(setField('buttons', toggle, 'hapticSteps', 0).hapticSteps, 0);   // 0 = plain on / off
  assert.equal(setField('buttons', toggle, 'hapticSteps', 1).hapticSteps, 2);
});

test('min = max: steps stay 2, and the control passes the checks (a file saved like that opens again)', () => {
  const step = setField('knobs', defaultKnob(0), 'hapticMode', KNOB_TYPE.STEP);
  const flat = setField('knobs', setField('knobs', step, 'minValue', 5), 'maxValue', 5);
  assert.deepEqual([flat.hapticSteps, stepLimit(flat)], [2, 2]);
  assert.deepEqual(checkControl('knobs', flat), []);
  const toggle = setField('buttons', defaultButton(0), 'hapticMode', BUTTON_TYPE.TOGGLE);
  assert.deepEqual(checkControl('buttons', setField('buttons', toggle, 'maxValue', 0)), []);
});

test('button: back to CC from another mode, a toggle\'s steps fit the range again', () => {
  const toggle = setField('buttons', setField('buttons', defaultButton(0), 'hapticMode', BUTTON_TYPE.TOGGLE), 'hapticSteps', 8);
  const note = setField('buttons', setField('buttons', toggle, 'controlMode', BUTTON_MODE.NOTE), 'maxValue', 3);
  const cc = setField('buttons', note, 'controlMode', BUTTON_MODE.CC7);
  assert.equal(cc.hapticSteps, 4);   // one step per value: 0–3
  assert.deepEqual(checkControl('buttons', cc), []);
});

test('the fields shown depend on the control', () => {
  const shown = (kind, c) => FIELDS[kind].filter((f) => applies(f, c)).map((f) => f.key);
  assert.deepEqual(shown('knobs', defaultKnob(0)), [
    'controlName', 'colorScheme', 'controlChannel', 'controlMode', 'controlParam', 'hapticMode', 'minValue', 'maxValue',
    'hapticIndent1', 'hapticIndent2',
  ]);
  assert.ok(shown('knobs', { ...defaultKnob(0), controlMode: KNOB_MODE.NRPN14 }).includes('nrpnAddress'));
  assert.ok(shown('buttons', { ...defaultButton(0), hapticMode: BUTTON_TYPE.TOGGLE }).includes('hapticSteps'));
  assert.ok(!shown('buttons', { ...defaultButton(0), hapticMode: BUTTON_TYPE.TOGGLE, controlMode: BUTTON_MODE.NOTE }).includes('hapticSteps'));
});

test('grid summaries and note names (middle C = C3, as stock shows it)', () => {
  const s = sampleSetup();
  assert.deepEqual([0, 1, 2].map((i) => summary('knobs', s.knobs[i])), ['ch1 · CC 20', 'ch1 · CC 2/34', 'ch2 · NRPN 1200']);
  assert.deepEqual([0, 2, 3].map((i) => summary('buttons', s.buttons[i])), ['ch1 · CC 64', 'ch10 · PC 5', 'ch10 · C1']);
  assert.deepEqual([noteName(0), noteName(60), noteName(127)], ['C-2', 'C3', 'G8']);
});
