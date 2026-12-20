import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StreamParser, CONFIG_REPLY_LENGTH } from '../src/protocol.js';
import { hex } from './util.js';

test('a reply split over chunks, then a message from Roto in the same chunk', () => {
  const p = new StreamParser();
  p.expect = 4;
  assert.deepEqual(p.push([0xa5, 0x00]), []);
  const ev = p.push([0x00, 0x08, 0x5a, 0x02, 0x03, 0x00, 0x01, 0x05]);
  assert.equal(ev.length, 2);
  assert.equal(ev[0].kind, 'reply');
  assert.equal(hex(ev[0].bytes), 'a5 00 00 08');
  assert.deepEqual([ev[1].kind, ev[1].type, ev[1].sub, hex(ev[1].data)], ['message', 2, 3, '05']);
  assert.equal(p.expect, 0);
});

test('an error reply is 2 bytes, whatever was expected', () => {
  const p = new StreamParser();
  p.expect = CONFIG_REPLY_LENGTH;
  const ev = p.push([0xa5, 0x01]);
  assert.equal(ev.length, 1);
  assert.equal(hex(ev[0].bytes), 'a5 01');
});

const kinds = (events) => events.map((e) => e.kind);

test('junk and replies nobody waits for are dropped', () => {
  const p = new StreamParser();
  assert.deepEqual(kinds(p.push([0x00, 0xa5, 0x00, 0x11, 0x22])), ['junk', 'junk']);
  assert.deepEqual(kinds(p.push([0x5a, 0x02, 0x03, 0x00, 0x01, 0x02])), ['message']);
  assert.deepEqual(kinds(p.push([0x5a, 0x7f])), ['junk', 'junk']);   // type 7F isn't Roto's: known at byte 2
  assert.deepEqual(kinds(p.push([0x5a, 0x02, 0x03, 0x00, 0x3f])), ['junk', 'junk', 'junk', 'junk', 'junk']);   // wrong length
  assert.deepEqual(kinds(p.push([0xa5])), ['junk']);   // a lone A5 with nothing in flight: dropped at once
});

test('a stray 5A before a reply does not hold the reply back', () => {
  const p = new StreamParser();
  p.expect = 2;
  assert.deepEqual(kinds(p.push([0x5a, 0xa5, 0x00])), ['junk', 'reply']);
});

test('a PLUGIN message with A5 in its hash, while a request is in flight', () => {
  const p = new StreamParser();
  p.expect = 16;
  const setPlugin = [0x5a, 0x03, 0x05, 0x00, 0x08, 0xa5, 0x07, 1, 2, 3, 4, 5, 6];
  const ev = p.push([...setPlugin, 0xa5, 0x00, 0x05, ...Array(13).fill(0)]);
  assert.deepEqual(kinds(ev), ['message', 'reply']);
  assert.equal(ev[1].bytes.length, 16);
});

test('chunk edges: right after A5, a message before the reply, an error reply then more', () => {
  const p = new StreamParser();
  p.expect = 4;
  assert.deepEqual(p.push([0xa5]), []);
  assert.deepEqual(kinds(p.push([0x00, 0x00, 0x08])), ['reply']);
  p.expect = 4;
  assert.deepEqual(kinds(p.push([0x5a, 0x02, 0x03, 0x00, 0x01, 0x07, 0xa5, 0x00, 0x00, 0x08])), ['message', 'reply']);
  p.expect = CONFIG_REPLY_LENGTH;
  const ev = p.push([0xa5, 0x01, 0x5a, 0x02, 0x03, 0x00, 0x01, 0x02]);
  assert.deepEqual(kinds(ev), ['reply', 'message']);
  assert.equal(hex(ev[0].bytes), 'a5 01');
});
