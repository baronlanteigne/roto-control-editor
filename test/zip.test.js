import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zip, crc32 } from '../src/zip.js';

/** Reads a stored ZIP back from its directory, as an unzipper does: [{ name, text }]. */
function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const text = (from, length) => new TextDecoder().decode(bytes.subarray(from, from + length));
  const end = bytes.length - 22;
  assert.equal(v.getUint32(end, true), 0x06054b50);
  const files = [];
  let d = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    assert.equal(v.getUint32(d, true), 0x02014b50);
    const nameLength = v.getUint16(d + 28, true);
    const at = v.getUint32(d + 42, true);
    assert.equal(v.getUint32(at, true), 0x04034b50);
    assert.deepEqual(bytes.slice(at + 4, at + 30), bytes.slice(d + 6, d + 32));   // the same fields in both places
    const size = v.getUint32(at + 18, true);
    const data = at + 30 + nameLength;
    assert.equal(v.getUint32(at + 14, true), crc32(bytes.subarray(data, data + size)));
    files.push({ name: text(d + 46, nameLength), text: text(data, size) });
    d += 46 + nameLength;
  }
  assert.equal(d, end);
  return files;
}

test('the checksum is ZIP\'s CRC-32', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);   // the standard check value
});

test('files come back out as they went in, names in UTF-8 too', () => {
  const files = [{ name: 'ROTO/MIDI/densité.json', text: '{ "a": "é" }' }, { name: 'ROTO/MIDI/empty.json', text: '' }, { name: 'b.json', text: 'x'.repeat(70000) }];
  assert.deepEqual(unzip(zip(files)), files);
});

test('no files: an empty ZIP', () => {
  assert.deepEqual(unzip(zip([])), []);
});

test('the date is the one given, in local time', () => {
  const bytes = zip([{ name: 'a', text: '' }], new Date(2026, 11, 16, 10, 45, 50));
  const v = new DataView(bytes.buffer);
  assert.equal(v.getUint16(10, true), (10 << 11) | (45 << 5) | 25);
  assert.equal(v.getUint16(12, true), (46 << 9) | (12 << 5) | 16);
});
