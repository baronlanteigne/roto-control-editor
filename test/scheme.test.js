import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scheme, HARMONIES, LIBRARY, SPREADS } from '../src/scheme.js';
import { Looks } from '../src/looks.js';
import { PALETTE } from '../src/palette.js';
import { defaultKnob, defaultButton } from '../src/model.js';
import { isHex } from '../src/colour.js';

const looks = new Looks();
const knobs = (n) => Array.from({ length: n }, (_, index) => ({ kind: 'knobs', index, control: defaultKnob(index) }));
const buttons = (n) => Array.from({ length: n }, (_, index) => ({ kind: 'buttons', index, control: defaultButton(index) }));
const PAIRS = 0, ROWS = 1, COLUMNS = 2;
const gradient = { type: 'gradient', from: '#FF0000', to: '#0000F6', long: false, blend: true, spread: PAIRS, reverse: false };
const colours = (list) => list.map((s) => s.colour);

test('a gradient starts and ends on its two colours', () => {
  const out = scheme(knobs(8), 'colorScheme', gradient, looks);
  assert.deepEqual([out[0].colour, out[7].colour], [71, 74]);
  assert.ok(new Set(colours(out)).size > 4);
  assert.equal(out[0].control.colorScheme, 71);
  assert.equal(out[3].control.controlName, 'KNOB 4');
});

test('reverse; one control takes the first colour; the long way round goes through other hues', () => {
  assert.deepEqual(colours(scheme(knobs(8), 'colorScheme', { ...gradient, reverse: true }, looks)), colours(scheme(knobs(8), 'colorScheme', gradient, looks)).reverse());
  assert.deepEqual(colours(scheme(knobs(1), 'colorScheme', gradient, looks)), [71]);
  assert.notDeepEqual(colours(scheme(knobs(8), 'colorScheme', { ...gradient, long: true }, looks)), colours(scheme(knobs(8), 'colorScheme', gradient, looks)));
});

test('a grey end has no hue of its own: white to blue passes through no other hue', () => {
  const out = scheme(knobs(8), 'colorScheme', { ...gradient, from: '#FFFFFF', to: '#0000F6' }, looks);
  for (const { colour } of out) {
    const [r, , b] = [1, 3, 5].map((i) => parseInt(PALETTE[colour].rgb.slice(i, i + 2), 16));
    assert.ok(b >= r - 10, `${PALETTE[colour].rgb} isn't bluish`);
  }
});

test('spread: a knob and its button together, or everything in a row, or a colour per column', () => {
  const both = [...knobs(8), ...buttons(8)];
  const pairs = colours(scheme(both, 'colorScheme', gradient, looks));
  assert.deepEqual(pairs.slice(0, 8), pairs.slice(8));
  const rows = colours(scheme(both, 'colorScheme', { ...gradient, spread: ROWS }, looks));
  assert.deepEqual([rows[0], rows[15]], [71, 74]);
  const columns = colours(scheme(knobs(16), 'colorScheme', { ...gradient, spread: COLUMNS }, looks));
  assert.deepEqual(columns.slice(0, 8), columns.slice(8));
});

test('LED colours go to buttons only, by how LEDs look', () => {
  const led = new Looks();
  led.set('led', 71, '#101010');
  led.set('led', 14, '#FF0000');
  const out = scheme([...knobs(2), ...buttons(2)], 'ledOnColor', gradient, led);
  assert.deepEqual(out.map(({ kind, index }) => [kind, index]), [['buttons', 0], ['buttons', 1]]);
  assert.deepEqual([out[0].control.ledOnColor, out[0].control.colorScheme], [14, 1]);
});

test('a palette repeats its colours, or blends through them', () => {
  const flat = { type: 'palette', palette: LIBRARY.findIndex(([n]) => n === 'Flat UI'), blend: false, spread: PAIRS, reverse: false };
  const out = colours(scheme(knobs(9), 'colorScheme', flat, looks));
  assert.deepEqual([out[7], out[8]], [out[0], out[1]]);
  assert.notEqual(colours(scheme(knobs(9), 'colorScheme', { ...flat, blend: true }, looks))[8], out[8]);
});

test('every harmony, palette and spread gives palette colours', () => {
  assert.ok(LIBRARY.every(([, , list]) => list.every(isHex)));
  const items = [...knobs(32), ...buttons(32)];
  const types = [...HARMONIES.map((_, harmony) => ({ type: 'harmony', base: '#FF6C02', harmony })), ...LIBRARY.map((_, palette) => ({ type: 'palette', palette }))];
  for (const t of types) for (const blend of [false, true]) SPREADS.forEach((_, spread) => {
    const out = scheme(items, 'colorScheme', { ...t, blend, spread, reverse: false }, looks);
    assert.ok(out.length === 64 && out.every((s) => PALETTE[s.colour]));
  });
});
