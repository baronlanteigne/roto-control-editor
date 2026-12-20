import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoSetups } from '../src/demo-setups.js';
import { checkControl } from '../src/fields.js';
import { parseSetupFile, setupToFile } from '../src/files.js';
import { sends } from '../src/distribute.js';

test('the Demo\'s setups hold only what Roto accepts, and no number twice', () => {
  const setups = demoSetups();
  assert.deepEqual(setups.map((s) => [s.index, s.name]), [[1, 'POLY SYNTH'], [2, 'MIXER'], [3, 'DRUMS']]);
  for (const s of setups) {
    const used = new Set();
    for (const kind of ['knobs', 'buttons']) {
      for (const c of s[kind].filter(Boolean)) {
        assert.deepEqual(checkControl(kind, c), [], `${s.name} ${c.controlName}`);
        const { type, fine } = sends(kind, c);
        for (const n of fine ? [c.controlParam, c.controlParam + 32] : [c.controlParam]) {
          assert.ok(!used.has(`${type} ${n}`), `${s.name}: ${type} ${n} twice (${c.controlName})`);
          used.add(`${type} ${n}`);
        }
      }
    }
    const text = setupToFile(s);
    assert.equal(setupToFile(parseSetupFile(text)), text);
  }
});
