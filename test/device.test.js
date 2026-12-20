import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RotoLink, RotoError } from '../src/link.js';
import { FakeRoto } from '../src/demo.js';
import { readInfo, readSetupNames, readSetup, writeSetup, selectSetup, selectPage, WriteFailed } from '../src/device.js';
import { parseSetupFile, setupToFile } from '../src/files.js';
import { defaultKnob } from '../src/model.js';
import { RotoTimeout } from '../src/link.js';
import { sampleSetup } from '../src/sample.js';
import { setupFiles } from './local-files.js';

function connected(setup, options) {
  const roto = new FakeRoto(options);
  if (setup) roto.loadSetup(setup);
  return { roto, link: new RotoLink(roto) };
}

const frames = (roto) => roto.log.map((f) => `${f[1]}/${f[2]}`);
const knob = (i) => ({ kind: 'knobs', index: i, control: defaultKnob(i) });

test('info and the 64 setup names', async () => {
  const { link } = connected();
  const info = await readInfo(link);
  assert.equal(info.firmware.version, '4.0.0');
  assert.equal(info.current, 0);
  const names = await readSetupNames(link);
  assert.equal(names.length, 64);
  assert.equal(names[63], 'SETUP 64');
});

test('readSetup returns what Roto holds; unused controls are null', async () => {
  const sample = sampleSetup();
  const { link } = connected(sample);
  const got = await readSetup(link, 0, sample.name);
  assert.equal(setupToFile(got), setupToFile(sample));
  assert.equal(got.knobs[5], null);
});

test('writeSetup: one config session that renames, sets and clears', async () => {
  const { roto, link } = connected(sampleSetup());
  const k = { ...defaultKnob(9), controlParam: 77, controlName: 'new one' };
  const refused = await writeSetup(link, 0, {
    name: 'renamed',
    changes: [{ kind: 'knobs', index: 9, control: k }, { kind: 'knobs', index: 0, control: null }],
  });
  assert.deepEqual(refused, []);
  assert.deepEqual(roto.log.map((f) => `${f[1]}/${f[2]}`), ['1/4', '2/4', '2/7', '2/9', '1/5']);
  const back = await readSetup(link, 0, 'renamed');
  assert.deepEqual(back.knobs[9], k);
  assert.equal(back.knobs[0], null);
  assert.equal(roto.setups[0].name, 'renamed');
});

test('readSetup throws on errors other than "unused"', async () => {
  const { link } = connected(sampleSetup(), { fault: (key, d) => (key === 0x0205 && d[1] === 3 ? 0x02 : undefined) });
  await assert.rejects(readSetup(link, 0), (e) => e instanceof RotoError && e.rc === 0x02);
});

test('readSetup checks the setup index, and names a setup it isn\'t told the name of', async () => {
  const { roto, link } = connected();
  await assert.rejects(readSetup(link, 64), RangeError);
  assert.equal(roto.log.length, 0);
  assert.equal((await readSetup(link, 2)).name, 'SETUP 03');
});

test('readSetup without a name asks Roto for it', async () => {
  const { link } = connected(sampleSetup());
  assert.equal((await readSetup(link, 0)).name, 'demo');
});

test('writeSetup checks every value before it starts', async () => {
  const { roto, link } = connected(sampleSetup());
  const bad = { ...defaultKnob(9), maxValue: 70000 };
  await assert.rejects(writeSetup(link, 0, { changes: [{ kind: 'knobs', index: 9, control: bad }] }), RangeError);
  await assert.rejects(writeSetup(link, 0, { changes: [{ kind: 'knob', index: 9, control: defaultKnob(9) }] }), TypeError);
  await assert.rejects(writeSetup(link, 0, { changes: [{ kind: 'knobs', index: 40, control: defaultKnob(9) }] }), RangeError);
  await assert.rejects(writeSetup(link, 64, { name: 'x' }), RangeError);
  assert.equal(roto.log.length, 0);
  assert.deepEqual(await writeSetup(link, 0, {}), []);   // nothing to do: nothing sent
  assert.equal(roto.log.length, 0);
});

test('writeSetup reports what Roto refused and still ends the session', async () => {
  const { roto, link } = connected(sampleSetup(), { fault: (key, d) => (key === 0x0207 && d[1] === 9 ? 0x02 : undefined) });
  const changes = [{ kind: 'knobs', index: 9, control: defaultKnob(9) }, { kind: 'knobs', index: 10, control: defaultKnob(10) }];
  const refused = await writeSetup(link, 0, { changes });
  assert.deepEqual(refused.map((r) => r.index), [9]);
  assert.ok(roto.setups[0].knobs[10]);
  assert.equal(roto.session, false);
});

test('writeSetup: START refused → nothing else is sent', async () => {
  const { roto, link } = connected(sampleSetup(), { fault: (key) => (key === 0x0104 ? 0x02 : undefined) });
  await assert.rejects(writeSetup(link, 0, { name: 'x' }), RotoError);
  assert.deepEqual(roto.log.map((f) => `${f[1]}/${f[2]}`), ['1/4']);
});

test('writeSetup: END refused → WriteFailed; the writes did happen', async () => {
  const { roto, link } = connected(sampleSetup(), { fault: (key) => (key === 0x0105 ? 0x02 : undefined) });
  const e = await writeSetup(link, 0, { name: 'renamed' }).catch((x) => x);
  assert.ok(e instanceof WriteFailed && e.cause instanceof RotoError);
  assert.deepEqual([e.applied, e.uncertain, e.unsent], [[{ name: 'renamed' }], null, []]);
  assert.equal(roto.setups[0].name, 'renamed');
});

test('writeSetup: a timeout mid-write → WriteFailed with what was done, then an END once the line is quiet', async () => {
  const roto = new FakeRoto({ fault: (key, d) => (key === 0x0207 && d[1] === 1 ? 'silent' : undefined) });
  const link = new RotoLink(roto, { timeoutMs: 30, quietMs: 20 });
  const e = await writeSetup(link, 0, { changes: [knob(0), knob(1), knob(2)] }).catch((x) => x);
  assert.ok(e instanceof WriteFailed && e.cause instanceof RotoTimeout);
  assert.match(e.message, /writing setup 1 stopped: no reply to "set knob 2 of setup 1"/);
  assert.deepEqual([e.applied.map((c) => c.index), e.uncertain.index, e.unsent.map((c) => c.index)], [[0], 1, [2]]);
  assert.deepEqual(frames(roto), ['1/4', '2/7', '2/7', '1/5']);
  assert.equal(roto.session, false);
});

test('writeSetup: no answer to START → an END anyway, and the timeout is thrown', async () => {
  const roto = new FakeRoto({ fault: (key) => (key === 0x0104 ? 'silent' : undefined) });
  const link = new RotoLink(roto, { timeoutMs: 30, quietMs: 20 });
  await assert.rejects(writeSetup(link, 0, { name: 'x' }), RotoTimeout);
  assert.deepEqual(frames(roto), ['1/4', '1/5']);
});

test('writeSetup: no answer to END → another END once the line is quiet, then WriteFailed', async () => {
  let ends = 0;
  const roto = new FakeRoto({ fault: (key) => (key === 0x0105 && ends++ === 0 ? 'silent' : undefined) });
  const link = new RotoLink(roto, { timeoutMs: 30, quietMs: 20 });
  const e = await writeSetup(link, 0, { name: 'x' }).catch((x) => x);
  assert.ok(e instanceof WriteFailed && e.cause instanceof RotoTimeout);
  assert.deepEqual(frames(roto), ['1/4', '2/4', '1/5', '1/5']);
  assert.equal(roto.session, false);
});

test('two writes that overlap run one after the other: their config sessions never mix', async () => {
  const { roto, link } = connected();
  await Promise.all([writeSetup(link, 0, { changes: [knob(0), knob(1)] }), writeSetup(link, 1, { changes: [knob(2)] })]);
  assert.deepEqual(frames(roto), ['1/4', '2/7', '2/7', '1/5', '1/4', '2/7', '1/5']);
});

test('selectSetup and selectPage: Roto shows that setup and page', async () => {
  const { roto, link } = connected();
  await selectSetup(link, 4);
  await selectPage(link, 0, 2);
  assert.deepEqual([roto.current, roto.page], [4, 2]);
  assert.throws(() => selectSetup(link, 64), RangeError);
});

test('ROTO-SETUP files survive a trip through the demo Roto (written with SET, read with GET)', async () => {
  for (const { name, text } of setupFiles()) {
    let setup;
    try {
      setup = parseSetupFile(text);
    } catch (e) {
      if (e.code === 'plugin') continue;
      throw e;
    }
    const { link } = connected();
    const changes = [];
    for (const kind of ['knobs', 'buttons']) {
      setup[kind].forEach((control, index) => { if (control) changes.push({ kind, index, control }); });
    }
    assert.deepEqual(await writeSetup(link, setup.index, { name: setup.name, changes }), [], name);
    assert.equal(setupToFile(await readSetup(link, setup.index, setup.name)), text, name);
  }
});

test('writeSetup: onDone after each one, refused or not; stop ends the session and leaves the rest', async () => {
  const roto = new FakeRoto({ fault: (key, d) => (key === 0x0207 && d[1] === 1 ? 0x01 : undefined) });
  const link = new RotoLink(roto);
  const changes = [0, 1, 2, 3].map((index) => ({ kind: 'knobs', index, control: defaultKnob(index) }));
  const done = [];
  const refused = await writeSetup(link, 0, { changes, onDone: (what, error) => done.push([what.index, !!error]), stop: () => done.length === 3 });
  assert.deepEqual(done, [[0, false], [1, true], [2, false]]);
  assert.deepEqual(refused.map((r) => r.index), [1]);
  assert.deepEqual(roto.setups[0].knobs.slice(0, 4).map(Boolean), [true, false, true, false]);
  assert.equal(roto.session, false);
});
