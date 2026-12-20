import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latest } from '../src/follow.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('latest: one call at a time; of the targets asked for meanwhile, only the newest runs', async () => {
  const calls = [];
  const run = latest(async (t) => {
    calls.push(t);
    await sleep(5);
    return t * 10;
  });
  const results = [1, 2, 3, 4].map((t) => run(t));
  assert.deepEqual(calls, [1]);   // the first goes at once
  assert.deepEqual(await Promise.all(results), [10, undefined, undefined, 40]);   // 2 and 3 were replaced
  assert.deepEqual(calls, [1, 4]);
  assert.equal(await run(5), 50);   // idle again: goes at once
  assert.deepEqual(calls, [1, 4, 5]);
});

test('latest: an error goes to that call only; the target waiting still runs', async () => {
  const calls = [];
  const run = latest(async (t) => {
    calls.push(t);
    await sleep(2);
    if (t === 1) throw new Error('no');
    return t;
  });
  const first = run(1);
  const second = run(2);
  await assert.rejects(first, /^Error: no$/);
  assert.equal(await second, 2);
  assert.deepEqual(calls, [1, 2]);
});

test('latest: a function that throws at once, or isn\'t async, works too', async () => {
  const run = latest((t) => {
    if (t === 0) throw new Error('zero');
    return t;
  });
  await assert.rejects(run(0), /zero/);
  assert.equal(await run(7), 7);
});

test('latest: cancel drops the target waiting (it resolves with undefined); the one running goes on', async () => {
  const calls = [];
  const run = latest(async (t) => {
    calls.push(t);
    await sleep(5);
    return t;
  });
  const first = run(1);
  const second = run(2);
  run.cancel();
  assert.deepEqual(await Promise.all([first, second]), [1, undefined]);
  assert.deepEqual(calls, [1]);
});
