import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToLab, labToHex, labToLch, lchToLab, hexToHsv, hsvToHex, distance, isHex } from '../src/colour.js';
import { PALETTE } from '../src/palette.js';

const near = (a, b, by = 0.001) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= by, `${a} isn't ${b}`));

test('OKLab: the published values for white and red', () => {
  near(hexToLab('#FFFFFF'), [1, 0, 0]);
  near(hexToLab('#000000'), [0, 0, 0]);
  near(hexToLab('#FF0000'), [0.628, 0.2249, 0.1258]);
});

test('every palette colour survives OKLab, OKLCH and HSV', () => {
  for (const { rgb } of PALETTE) {
    assert.equal(labToHex(hexToLab(rgb)), rgb);
    assert.equal(labToHex(lchToLab(labToLch(hexToLab(rgb)))), rgb);
    assert.equal(hsvToHex(hexToHsv(rgb)), rgb);
  }
});

test('a colour no screen can show is cut to one it can', () => {
  assert.match(labToHex([0.9, 0.4, 0.4]), /^#[0-9A-F]{6}$/);
  assert.equal(labToHex([1.3, 0, 0]), '#FFFFFF');
  assert.equal(labToHex([-0.2, 0, 0]), '#000000');
});

test('distance: black to white = 1; isHex wants #RRGGBB', () => {
  assert.ok(Math.abs(distance(hexToLab('#000000'), hexToLab('#FFFFFF')) - 1) < 0.001);
  assert.deepEqual(['#12aBcD', '12ABCD', '#12ABC', '#12ABCG', null].map(isHex), [true, false, false, false, false]);
});
