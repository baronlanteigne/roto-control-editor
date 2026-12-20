import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PALETTE, pickerCell } from '../src/palette.js';
import { COLOUR_COUNT } from '../src/model.js';

test('83 colours from the spec, each with the text colour that reads on it', () => {
  assert.equal(PALETTE.length, COLOUR_COUNT);
  for (const { rgb, text } of PALETTE) {
    assert.match(rgb, /^#[0-9A-F]{6}$/);
    assert.ok(text === 'black' || text === 'white');
  }
  assert.deepEqual(PALETTE[0], { rgb: '#FF94A0', text: 'black' });
  assert.deepEqual(PALETTE[47], { rgb: '#81B04A', text: 'black' });
  assert.deepEqual(PALETTE[70], { rgb: '#101010', text: 'white' });
  assert.deepEqual(PALETTE[82], { rgb: '#84007B', text: 'white' });
});

test('the stock picker: 14 columns, row by row', () => {
  assert.deepEqual(pickerCell(0), { row: 0, column: 0 });
  assert.deepEqual(pickerCell(15), { row: 1, column: 1 });
  assert.deepEqual(pickerCell(82), { row: 5, column: 12 });
});
