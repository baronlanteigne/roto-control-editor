import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RotoLink, RotoTimeout, RotoError, RotoDropped } from '../src/link.js';
import { FakeRoto } from '../src/demo.js';
import { cmd, encodeName, ReplyMismatch } from '../src/protocol.js';

test('requests go one at a time and resolve in order', async () => {
  const roto = new FakeRoto();
  const link = new RotoLink(roto);
  const [fw, mode, setup] = await Promise.all([
    link.request(cmd.getFirmware()), link.request(cmd.getMode()), link.request(cmd.getSetup(0)),
  ]);
  assert.equal(fw.version, '4.0.0');
  assert.deepEqual(mode, { mode: 0, page: 0 });
  assert.equal(setup.name, 'SETUP 01');
  assert.equal(roto.log.length, 3);
});

test('an error reply rejects with RotoError, and the queue goes on', async () => {
  const link = new RotoLink(new FakeRoto());
  await assert.rejects(link.request(cmd.getKnob(0, 0)), RotoError);   // unused control
  assert.equal((await link.request(cmd.getSetup(1))).name, 'SETUP 02');
});

test('one timeout drops the whole queue; the dropped requests name themselves', async () => {
  const roto = new FakeRoto({ silent: true });
  const link = new RotoLink(roto, { timeoutMs: 30, quietMs: 10 });
  const [fw, mode, setup] = await Promise.allSettled([
    link.request(cmd.getFirmware()), link.request(cmd.getMode()), link.request(cmd.getSetup(0)),
  ]);
  assert.ok(fw.reason instanceof RotoTimeout);
  assert.ok(mode.reason instanceof RotoDropped);
  assert.equal(mode.reason.message, '"get mode" wasn\'t sent: no reply to "get firmware"');
  assert.equal(setup.reason.label, 'get setup 1');
  assert.equal(roto.log.length, 1);   // only the first request was ever sent
});

test('config writes wait slowTimeoutMs: a control with step names takes ~0.6–0.9 s on Roto (measured)', async () => {
  const slow = (key) => (key === 0x0207 || key === 0x0208 || key === 0x0209 ? 80 : 0);
  const link = new RotoLink(new FakeRoto({ latencyMs: slow }), { timeoutMs: 30, slowTimeoutMs: 200, quietMs: 10 });
  const knob = { controlIndex: 0, controlMode: 0, controlChannel: 1, controlParam: 1, nrpnAddress: 0, minValue: 0, maxValue: 127,
    controlName: 'x', colorScheme: 0, hapticMode: 0, hapticIndent1: 255, hapticIndent2: 255, hapticSteps: 0, stepNames: [] };
  await link.request(cmd.startConfig());
  await link.request(cmd.setKnob(0, knob));
  await link.request(cmd.clearControl(0, 'knobs', 0));
  await link.request(cmd.endConfig());
  for (const c of [cmd.setKnob(0, knob), cmd.setButton(0, { ...knob, ledOnColor: 0, ledOffColor: 0 }), cmd.clearControl(0, 'knobs', 0), cmd.clearSetup(0)]) {
    assert.equal(c.slow, true, c.label);
  }
  for (const c of [cmd.getFirmware(), cmd.getKnob(0, 0), cmd.startConfig(), cmd.endConfig(), cmd.setMode(0, 0)]) assert.ok(!c.slow, c.label);
});

test('a reply for another request drops the queue (replies are out of step)', async () => {
  const sent = [];
  let listener = () => {};
  const transport = {   // always answers as setup 32
    onData: (fn) => { listener = fn; },
    write: (b) => {
      sent.push(b);
      setTimeout(() => listener(Uint8Array.from([0xa5, 0x00, 0x1f, ...encodeName('SETUP 32')])), 0);
    },
  };
  const link = new RotoLink(transport);
  await Promise.all([
    assert.rejects(link.request(cmd.getSetup(4)), ReplyMismatch),
    assert.rejects(link.request(cmd.getSetup(5)), RotoDropped),
  ]);
  assert.equal(sent.length, 1);
});

test('messages from Roto reach onMessage', async () => {
  const roto = new FakeRoto();
  const got = [];
  new RotoLink(roto, { onMessage: (m) => got.push([m.type, m.sub, [...m.data]]) });
  roto.selectSetup(4);
  roto.selectPage(2);
  roto.selectSetup(7);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(got, [[2, 3, [4]], [1, 3, [0, 0x10]], [2, 3, [7]]]);
});

test('an error in onMessage is reported, and replies keep coming', async () => {
  const roto = new FakeRoto();
  const errors = [];
  const link = new RotoLink(roto, { onMessage: () => { throw new Error('ui bug'); }, onError: (e) => errors.push(e.message) });
  roto.selectSetup(4);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(errors, ['ui bug']);
  assert.equal((await link.request(cmd.getSetup(1))).name, 'SETUP 02');
});

test('a write that fails rejects the request and the queue', async () => {
  const transport = { onData: () => {}, write: () => Promise.reject(new Error('port gone')) };
  const link = new RotoLink(transport);
  await Promise.all([
    assert.rejects(link.request(cmd.getFirmware()), /port gone/),
    assert.rejects(link.request(cmd.getMode()), (e) => e instanceof RotoDropped && /port gone/.test(e.message)),
  ]);
});

test('after a drop, the next request works', async () => {
  let n = 0;
  const roto = new FakeRoto({ fault: () => (n++ === 0 ? 'silent' : undefined) });
  const link = new RotoLink(roto, { timeoutMs: 30, quietMs: 10 });
  await assert.rejects(link.request(cmd.getFirmware()), RotoTimeout);
  assert.equal((await link.request(cmd.getFirmware())).version, '4.0.0');
});

test('a late reply is ignored: after a timeout the link waits for the line to go quiet', async () => {
  // GET SETUP 4 answers after 300 ms, too late. Without the quiet period, GET SETUP 6 goes out at 200 ms, and the late
  // reply (at 300) lands while it's in flight (its own reply comes at 350): a mismatch. With it, the late reply restarts
  // the quiet period (300 → 450), and GET SETUP 6 goes out after.
  const roto = new FakeRoto({ latencyMs: (key, d) => (key === 0x0202 ? (d[0] === 3 ? 300 : 150) : 0) });
  const link = new RotoLink(roto, { timeoutMs: 200, quietMs: 150 });
  await assert.rejects(link.request(cmd.getSetup(3)), RotoTimeout);
  assert.equal((await link.request(cmd.getSetup(5))).name, 'SETUP 06');
});

test('a line that never goes quiet: the quiet wait ends after maxHushMs, and what was queued goes out', async () => {
  const sent = [];
  let listener = () => {};
  const noise = setInterval(() => listener(Uint8Array.of(0x00)), 5);   // a byte every 5 ms, forever
  const transport = { onData: (fn) => { listener = fn; }, write: (b) => { sent.push(b); } };
  const link = new RotoLink(transport, { timeoutMs: 30, quietMs: 20, maxHushMs: 100 });
  try {
    await assert.rejects(link.request(cmd.getFirmware()), RotoTimeout);
    const next = link.request(cmd.getMode()).catch((e) => e);
    const stuck = new Promise((r) => { setTimeout(() => r('still queued'), 400).unref(); });
    assert.ok(await Promise.race([next, stuck]) instanceof RotoTimeout);   // it went out (nobody answers it)
    assert.equal(sent.length, 2);
  } finally {
    clearInterval(noise);
  }
});

test('onDrop hears each drop, and idle says when the line is free', async () => {
  const drops = [];
  const link = new RotoLink(new FakeRoto({ silent: true }), { timeoutMs: 20, quietMs: 20, onDrop: (e) => drops.push(e.name) });
  assert.equal(link.idle, true);
  const asked = link.request(cmd.getFirmware());
  assert.equal(link.idle, false);
  await assert.rejects(asked, RotoTimeout);
  assert.deepEqual(drops, ['RotoTimeout']);
  assert.equal(link.idle, false);   // waiting for quiet
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(link.idle, true);
});

test('an exclusive job that fails doesn\'t block the next', async () => {
  const link = new RotoLink(new FakeRoto());
  await assert.rejects(link.exclusive(async () => { throw new Error('boom'); }), /boom/);
  assert.equal(await link.exclusive(async () => (await link.request(cmd.getFirmware())).version), '4.0.0');
  assert.equal(link.idle, true);
});

test('error codes read in hex', () => {
  assert.match(new RotoError('get knob 1 of setup 1', 0xfd).message, /code FD/);
});
