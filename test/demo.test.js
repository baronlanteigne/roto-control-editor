import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeRoto } from '../src/demo.js';
import { cmd } from '../src/protocol.js';
import { sampleSetup } from '../src/sample.js';
import { hex } from './util.js';

const ask = (roto, command) => new Promise((resolve) => {
  roto.onData(resolve);
  roto.write(command.tx);
});

test('answers GET FW, and records each request', async () => {
  const roto = new FakeRoto();
  assert.equal(hex(await ask(roto, cmd.getFirmware())), 'a5 00 04 00 00 64 65 6d 6f 30 30 30');   // "demo000"
  assert.equal(roto.log.length, 1);
});

test('refuses config writes outside a config session', async () => {
  const roto = new FakeRoto();
  assert.equal(hex(await ask(roto, cmd.setSetupName(0, 'x'))), 'a5 01');
  await ask(roto, cmd.startConfig());
  assert.equal(hex(await ask(roto, cmd.setSetupName(0, 'x'))), 'a5 00');
  assert.equal(roto.setups[0].name, 'x');
});

test('with the sample loaded, setup 1 has controls', async () => {
  const roto = new FakeRoto({ withSample: true });
  assert.equal((await ask(roto, cmd.getKnob(0, 0))).length, 239);
  assert.equal(hex(await ask(roto, cmd.getKnob(0, 5))), 'a5 fd');   // unused
  assert.equal(hex(await ask(roto, cmd.getKnob(64, 0))), 'a5 fb');   // no setup 65
});

test('refuses a SET whose length does not match its step count', async () => {
  const roto = new FakeRoto();
  await ask(roto, cmd.startConfig());
  const tx = cmd.setKnob(0, sampleSetup().knobs[3]).tx;
  const short = tx.subarray(0, tx.length - 13).map((x, i) => (i === 4 ? x - 13 : x));   // 4 steps, 3 names
  assert.equal(hex(await ask(roto, { tx: short })), 'a5 01');
});
