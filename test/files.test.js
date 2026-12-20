import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSetupFile, setupToFile, fileNameFor, exportName, exportFiles, SetupFileError } from '../src/files.js';
import { sampleSetup } from '../src/sample.js';
import { emptySetup } from '../src/model.js';
import { setupFiles } from './local-files.js';

test('save, open, save gives the same bytes', () => {
  const text = setupToFile(sampleSetup());
  assert.equal(setupToFile(parseSetupFile(text)), text);
});

test('a saved file has ROTO-SETUP layout', () => {
  const text = setupToFile(sampleSetup());
  assert.ok(text.startsWith('{\n    "version": 1,\n    "type": "MIDI",\n'));
  assert.ok(!text.endsWith('\n'));
  const j = JSON.parse(text);
  assert.deepEqual(Object.keys(j), ['version', 'type', 'name', 'index', 'knobs', 'buttons']);
  assert.deepEqual(j.knobs.map((k) => k.controlIndex), [0, 1, 2, 3, 4, 8, 31]);
});

test('keys the editor does not know are kept', () => {
  const j = JSON.parse(setupToFile(sampleSetup()));
  j.futureThing = { a: 1 };
  j.knobs[0].newField = 7;
  const text = JSON.stringify(j, null, 4);
  assert.equal(setupToFile(parseSetupFile(text)), text);
});

test('a "__proto__" key in a file stays data', () => {
  const text = setupToFile(sampleSetup()).replace(/\n}$/, ',\n    "__proto__": 1\n}');
  const setup = parseSetupFile(text);
  assert.equal(Object.getPrototypeOf(setup.extra), Object.prototype);
  assert.equal(setupToFile(setup), text);
});

test('controls land in their slots', () => {
  const s = parseSetupFile(setupToFile(sampleSetup()));
  assert.equal(s.knobs[31].controlName, 'densit é');
  assert.equal(s.knobs[5], null);
  assert.equal(s.buttons[3].controlName, 'Kick');
});

test('controlIndex is written from the slot', () => {
  const s = sampleSetup();
  s.knobs[9] = { ...s.knobs[0] };   // a pasted copy still says controlIndex 0
  const back = parseSetupFile(setupToFile(s));
  assert.equal(back.knobs[9].controlIndex, 9);
  assert.equal(back.knobs[0].controlIndex, 0);
});

test('PLUGIN files are refused with a clear message', () => {
  const plugin = JSON.stringify({ version: 1, type: 'PLUGIN', name: 'x', hash: 'abc', knobs: [], buttons: [] });
  assert.throws(() => parseSetupFile(plugin), (e) => e instanceof SetupFileError && e.code === 'plugin' && /later version/.test(e.message));
});

test('junk is refused', () => {
  assert.throws(() => parseSetupFile('nope'), SetupFileError);
  assert.throws(() => parseSetupFile('{"a":1}'), SetupFileError);
  const base = { version: 1, type: 'MIDI', name: 'x', index: 0, knobs: [], buttons: [] };
  const patches = [
    { index: 64 }, { index: -1 }, { index: '3' }, { index: undefined }, { name: 5 }, { name: undefined },
    { version: 2 }, { type: 'OTHER' },
    { knobs: [{ controlIndex: 40 }] }, { knobs: [{ controlIndex: 1.5 }] }, { knobs: [{ controlIndex: 1 }, { controlIndex: 1 }] },
  ];
  for (const patch of patches) {
    assert.throws(
      () => parseSetupFile(JSON.stringify({ ...base, ...patch })),
      (e) => e instanceof SetupFileError && e.code === 'invalid',
      JSON.stringify(patch),
    );
  }
});

test('a control with a bad value is refused, and the message names it', () => {
  const j = JSON.parse(setupToFile(sampleSetup()));
  j.knobs[0].controlChannel = 17;
  assert.throws(() => parseSetupFile(JSON.stringify(j)), (e) => e instanceof SetupFileError && e.message === 'knob 1: controlChannel 17 isn\'t 1–16');
  const k = JSON.parse(setupToFile(sampleSetup()));
  delete k.buttons[0].ledOnColor;
  k.buttons[0].controlChannel = 0;
  assert.throws(() => parseSetupFile(JSON.stringify(k)), /^SetupFileError: button 1: ledOnColor undefined doesn't fit 0–255 \(and 1 more\)$/);
});

test('file names', () => {
  assert.equal(fileNameFor({ name: 'a/b:c', index: 0 }), 'a_b_c.json');
  assert.equal(fileNameFor({ name: '  ', index: 2 }), 'SETUP 03.json');
  assert.equal(fileNameFor({ name: 'CON', index: 0 }), '_CON.json');
  assert.equal(fileNameFor({ name: '..hidden. ', index: 0 }), 'hidden.json');
  assert.equal(fileNameFor({ name: 'nul.tar', index: 0 }), '_nul.tar.json');
  assert.equal(fileNameFor({ name: '. . x', index: 0 }), 'x.json');
});

test('Export All: ROTO-SETUP\'s folder name, and only the setups in use', () => {
  assert.equal(exportName(new Date(2026, 11, 6, 9, 5, 50)), 'ROTO-CONTROL 2026-12-06 09.05.50');
  const named = { ...emptySetup(7), name: 'plans' };
  const files = exportFiles([sampleSetup(), emptySetup(1), named], 'X');
  assert.deepEqual(files.map((f) => f.name), ['X/MIDI/demo.json', 'X/MIDI/plans.json']);
  assert.equal(files[0].text, setupToFile(sampleSetup()));
});

test('Export All: setups with the same name get their number', () => {
  const at = (index, name) => ({ ...emptySetup(index), name });
  const names = (...setups) => exportFiles(setups, 'X').map((f) => f.name.slice(7));
  assert.deepEqual(names(at(0, 'lead'), at(4, 'Lead'), at(9, 'bass')), ['lead (setup 1).json', 'Lead (setup 5).json', 'bass.json']);
  assert.deepEqual(names(at(0, 'a/b'), at(1, 'a:b')), ['a_b (setup 1).json', 'a_b (setup 2).json']);
});

test('ROTO-SETUP files round-trip byte for byte', () => {
  let midi = 0;
  for (const { name, text } of setupFiles()) {
    let setup;
    try {
      setup = parseSetupFile(text);
    } catch (e) {
      if (e.code === 'plugin') continue;
      throw new Error(`${name}: ${e.message}`);
    }
    assert.equal(setupToFile(setup), text, name);
    midi++;
  }
  assert.ok(midi > 0, 'no MIDI files found');
});
