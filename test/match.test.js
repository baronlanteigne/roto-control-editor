import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORDER, ROUNDS, coloursOf, roundItems, firstOpenRound, spareSetup } from '../src/match.js';
import { Looks } from '../src/looks.js';
import { checkControl } from '../src/fields.js';
import { defaultSetupName } from '../src/model.js';

test('every colour comes once, in 11 rounds, the default colour first', () => {
  assert.equal(ORDER[0], 1);
  assert.deepEqual([...ORDER].sort((a, b) => a - b), Array.from({ length: 83 }, (_, i) => i));
  assert.equal(ROUNDS, 11);
  assert.deepEqual([coloursOf(0).length, coloursOf(10).length], [8, 3]);
});

test('a round: each colour on a knob screen, a button screen and its LED, whether on or off', () => {
  const [c] = coloursOf(1);
  const items = roundItems(1);
  assert.equal(items.length, 16);
  const [knob, button] = items.map(({ as }) => as(null));
  assert.deepEqual([knob.colorScheme, knob.controlName], [c, `COLOUR ${c}`]);
  assert.deepEqual([button.colorScheme, button.ledOnColor, button.ledOffColor], [c, c, c]);
  for (let r = 0; r < ROUNDS; r++) for (const { kind, as } of roundItems(r)) if (as()) assert.deepEqual(checkControl(kind, as()), []);
});

test('the last round clears the places it has no colour for', () => {
  const items = roundItems(10);
  assert.equal(items.length, 16);
  assert.deepEqual(items.filter(({ as }) => as({}) === null).map(({ index }) => index), [3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
});

test('matching goes on where it was left', () => {
  const looks = new Looks();
  assert.equal(firstOpenRound(looks), 0);
  for (const i of coloursOf(0)) looks.set('screen', i, '#111111');
  assert.equal(firstOpenRound(looks), 0, 'its LEDs are still open');
  for (const i of coloursOf(0)) looks.set('led', i, '#111111');
  assert.equal(firstOpenRound(looks), 1);
  for (const i of ORDER) for (const s of ['screen', 'led']) looks.set(s, i, '#111111');
  assert.equal(firstOpenRound(looks), 0);
});

test('the spare setup offered: the last one nobody named', () => {
  const names = Array.from({ length: 64 }, (_, i) => defaultSetupName(i));
  assert.equal(spareSetup(names), 63);
  names[63] = 'mine';
  assert.equal(spareSetup(names), 62);
  assert.equal(spareSetup(names.map(() => 'x')), null);
});
