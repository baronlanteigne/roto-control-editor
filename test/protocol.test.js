import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeName, decodeName, cmd, ReplyMismatch,
  knobSetData, buttonSetData, knobReply, buttonReply, readKnob, CONFIG_REPLY_LENGTH,
  decodeMessage, pageByte, pageFromByte,
} from '../src/protocol.js';
import { sampleSetup } from '../src/sample.js';
import { KNOB_KEYS, BUTTON_KEYS, defaultKnob } from '../src/model.js';
import { hex, bytes } from './util.js';

test('request frames match the spec', () => {
  assert.equal(hex(cmd.getFirmware().tx), '5a 01 01 00 00');
  assert.equal(hex(cmd.getMode().tx), '5a 01 02 00 00');
  assert.equal(hex(cmd.setMode(0, 3).tx), '5a 01 03 00 02 00 18');
  assert.equal(hex(cmd.startConfig().tx), '5a 01 04 00 00');
  assert.equal(hex(cmd.endConfig().tx), '5a 01 05 00 00');
  assert.equal(hex(cmd.getCurrentSetup().tx), '5a 02 01 00 00');
  assert.equal(hex(cmd.getSetup(0x1f).tx), '5a 02 02 00 01 1f');
  assert.equal(hex(cmd.setSetup(1).tx), '5a 02 03 00 01 01');
  assert.equal(hex(cmd.clearControl(3, 'buttons', 7).tx), '5a 02 09 00 03 03 01 07');
  assert.equal(hex(cmd.clearSetup(3).tx), '5a 02 0a 00 01 03');
  assert.equal(hex(cmd.setSetupName(0, 'sample').tx), '5a 02 04 00 0e 00 73 61 6d 70 6c 65 00 00 00 00 00 00 00');
});

test('names: UTF-8, at most 12 bytes, NUL padded to 13', () => {
  assert.equal(encodeName('sample').length, 13);
  assert.equal(encodeName('x')[12], 0);
  assert.equal(decodeName(encodeName('densit é')), 'densit é');
  assert.equal(decodeName(encodeName('ABCDEFGHIJKLMNOP')), 'ABCDEFGHIJKL');
  assert.equal(decodeName(encodeName('ééééééé')), 'éééééé');   // 14 bytes → cut on a character boundary
  assert.equal(hex(encodeName(undefined)), hex(new Uint8Array(13)));
  assert.equal(decodeName(encodeName('x'.repeat(100000))), 'x'.repeat(12));
});

test('replies captured from a Roto decode', () => {
  assert.deepEqual(cmd.getFirmware().decode(bytes('a5 00 04 00 00 66 34 61 61 39 35 39')), { version: '4.0.0', git: 'f4aa959' });
  assert.deepEqual(cmd.getMode().decode(bytes('a5 00 00 08')), { mode: 0, page: 1 });
  assert.deepEqual(
    cmd.getSetup(0x1f).decode(bytes('a5 00 1f 53 45 54 55 50 20 33 32 00 00 00 00 00')),
    { index: 31, name: 'SETUP 32' },
  );
});

test('knob and button frames', () => {
  assert.equal(hex(cmd.getKnob(2, 5).tx), '5a 02 05 00 02 02 05');   // the spec's length 0001 is wrong
  assert.equal(hex(cmd.getButton(2, 5).tx), '5a 02 06 00 02 02 05');
});

test('SET data: 29 bytes + 13 per step name', () => {
  const s = sampleSetup();
  for (const k of s.knobs.filter(Boolean)) assert.equal(knobSetData(0, k).length, 29 + 13 * k.hapticSteps);
  for (const b of s.buttons.filter(Boolean)) assert.equal(buttonSetData(0, b).length, 29 + 13 * b.hapticSteps);
  assert.equal(hex(cmd.setKnob(0, s.knobs[0]).tx.subarray(0, 5)), '5a 02 07 00 1d');
  assert.equal(hex(cmd.setButton(0, s.buttons[1]).tx.subarray(0, 5)), '5a 02 08 00 44');   // 29 + 3 × 13 = 68
});

test('GET replies decode to the same control', () => {
  const s = sampleSetup();
  for (const k of s.knobs.filter(Boolean)) {
    const r = knobReply(5, k);
    assert.equal(r.length, CONFIG_REPLY_LENGTH);
    assert.deepEqual(cmd.getKnob(5, k.controlIndex).decode(r), k);
  }
  for (const b of s.buttons.filter(Boolean)) {
    assert.deepEqual(cmd.getButton(5, b.controlIndex).decode(buttonReply(5, b)), b);
  }
});

test('SET data decodes back to the control (what the demo Roto stores)', () => {
  const k = sampleSetup().knobs[3];   // a STEP knob with names
  assert.deepEqual(readKnob(Uint8Array.from(knobSetData(9, k)), 0, k.hapticSteps), { setupIndex: 9, control: k });
});

test('SET frames byte for byte (layout of spec v1.3 §3.7, §3.8)', () => {
  const s = sampleSetup();
  assert.equal(
    hex(cmd.setKnob(0, s.knobs[3]).tx),
    '5a 02 07 00 51 00 03 00 03 1e 00 00 00 00 00 7f 57 61 76 65 00 00 00 00 00 00 00 00 00 0d 01 ff ff 04 '
      + '73 69 6e 65 00 00 00 00 00 00 00 00 00 74 72 69 00 00 00 00 00 00 00 00 00 00 '
      + '73 61 77 00 00 00 00 00 00 00 00 00 00 73 71 75 61 72 65 00 00 00 00 00 00 00',
  );
  assert.equal(
    hex(cmd.setButton(0, s.buttons[1]).tx),
    '5a 02 08 00 44 00 01 00 01 41 ff ff 00 00 00 02 52 61 6e 67 65 00 00 00 00 00 00 00 00 01 0e 46 01 03 '
      + '6c 6f 77 00 00 00 00 00 00 00 00 00 00 6d 69 64 00 00 00 00 00 00 00 00 00 00 68 69 67 68 00 00 00 00 00 00 00 00 00',
  );
});

test('GET replies captured from a Roto (knob name blanked) decode, keys in file order', () => {
  const pad = (h) => bytes(h + ' 00'.repeat(CONFIG_REPLY_LENGTH - bytes(h).length));
  const knob = cmd.getKnob(5, 0).decode(pad(`a5 00 05 00 01 06 00 00 00 00 00 3f ff ${hex(encodeName('KNOB 1'))} 26 02 ff ff 00`));
  assert.deepEqual(Object.keys(knob), KNOB_KEYS);
  assert.deepEqual(knob, {
    controlIndex: 0, controlMode: 1, controlChannel: 6, controlParam: 0, nrpnAddress: 0, minValue: 0, maxValue: 16383,
    controlName: 'KNOB 1', colorScheme: 38, hapticMode: 2, hapticIndent1: 255, hapticIndent2: 255, hapticSteps: 0,
    stepNames: Array(16).fill(''),
  });
  const button = cmd.getButton(5, 0).decode(pad(`a5 00 05 00 00 06 40 ff ff 00 00 00 7f ${hex(encodeName('BUTTON 1'))} 01 0e 46 00 00`));
  assert.deepEqual(Object.keys(button), BUTTON_KEYS);
  assert.deepEqual(button, {
    controlIndex: 0, controlMode: 0, controlChannel: 6, controlParam: 64, nrpnAddress: 65535, minValue: 0, maxValue: 127,
    controlName: 'BUTTON 1', colorScheme: 1, ledOnColor: 14, ledOffColor: 70, hapticMode: 0, hapticSteps: 0,
    stepNames: Array(16).fill(''),
  });
});

test('a reply for another setup or control is refused', () => {
  const setup32 = bytes('a5 00 1f 53 45 54 55 50 20 33 32 00 00 00 00 00');
  assert.throws(() => cmd.getSetup(5).decode(setup32), ReplyMismatch);
  const knob1 = knobReply(5, defaultKnob(0));
  assert.throws(() => cmd.getKnob(5, 1).decode(knob1), ReplyMismatch);
  assert.throws(() => cmd.getKnob(4, 0).decode(knob1), ReplyMismatch);
});

test('bad values throw before anything is sent', () => {
  const k = defaultKnob(0);
  assert.throws(() => cmd.setKnob(0, { ...k, maxValue: 70000 }), RangeError);
  assert.throws(() => cmd.setKnob(0, { ...k, controlChannel: undefined }), RangeError);
  assert.throws(() => cmd.setKnob(0, { ...k, colorScheme: 256 }), RangeError);
  assert.throws(() => cmd.setKnob(0, { ...k, hapticSteps: 1.5 }), RangeError);
  assert.throws(() => cmd.setKnob(0, { ...k, hapticSteps: 17 }), /hapticSteps 17/);
  assert.throws(() => cmd.clearControl(0, 'knob', 3), TypeError);
  assert.throws(() => cmd.setMode(0, undefined), RangeError);
  assert.throws(() => cmd.setMode(0, 1.5), RangeError);
  assert.throws(() => cmd.setMode(0, 4), RangeError);
});

test('step names stay 16, however many the bytes claim', () => {
  const k = sampleSetup().knobs[3];
  assert.equal(readKnob(knobSetData(0, k), 0, 20).control.stepNames.length, 16);
});

test('Roto\'s own messages decode', () => {
  assert.deepEqual(decodeMessage({ type: 2, sub: 3, data: Uint8Array.of(17) }), { kind: 'setup', setup: 17 });
  assert.deepEqual(decodeMessage({ type: 1, sub: 3, data: Uint8Array.of(0, 0x18) }), { kind: 'mode', mode: 0, page: 3 });
  const learned = decodeMessage({ type: 2, sub: 0x0b, data: Uint8Array.of(0, 1, 2) });
  assert.equal(learned.kind, 'other');
  assert.equal(learned.sub, 0x0b);
});

test('the page byte: PI = page << 3', () => {
  assert.deepEqual([0, 1, 2, 3].map(pageByte), [0x00, 0x08, 0x10, 0x18]);
  assert.equal(pageFromByte(0x18), 3);
  assert.throws(() => pageByte(4), RangeError);
});

test('GET MODE: a mode or page byte Roto can\'t send means the replies are out of step', () => {
  assert.throws(() => cmd.getMode().decode(bytes('a5 00 a5 00')), ReplyMismatch);   // a late A5 00 followed by another
  assert.throws(() => cmd.getMode().decode(bytes('a5 00 00 09')), ReplyMismatch);
  assert.deepEqual(cmd.getMode().decode(bytes('a5 00 03 18')), { mode: 3, page: 3 });
});
