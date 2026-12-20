import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Looks, parseLooks, surfaceOf } from '../src/looks.js';
import { DEFAULT_LOOKS } from '../src/looks-default.js';
import { PALETTE } from '../src/palette.js';
import { hexToLab, distance } from '../src/colour.js';

const L = (hex) => hexToLab(hex)[0];

test('nothing matched: every colour looks as in the spec', () => {
  const looks = new Looks();
  PALETTE.forEach(({ rgb }, i) => assert.equal(looks.look('screen', i), rgb));
  assert.equal(looks.look('led', 200), null);
});

test('a matched colour looks as matched, on its own surface only', () => {
  const looks = new Looks();
  const before = looks.version;
  looks.set('screen', 71, '#aa1010');
  assert.equal(looks.look('screen', 71), '#AA1010');
  assert.equal(looks.look('led', 71), '#FF0000');
  assert.deepEqual([looks.count('screen'), looks.count('led'), looks.isMatched('screen', 71)], [1, 0, true]);
  assert.ok(looks.version > before);
  looks.set('screen', 71, null);
  assert.equal(looks.look('screen', 71), '#FF0000');
});

test('the others are estimated: near ones move along, far ones hardly', () => {
  const looks = new Looks();
  looks.set('screen', 14, '#801010');   // #FF3634 looks much darker
  const moved = (i) => L(PALETTE[i].rgb) - L(looks.look('screen', i));
  assert.ok(moved(71) > 0.1, 'pure red, right beside it');
  assert.ok(moved(21) < 0.03, 'cyan, across');
});

test('every colour matched darker by the same amount, but one: that one is estimated darker too', () => {
  const looks = new Looks();
  PALETTE.forEach(({ rgb }, i) => { if (i !== 30) looks.set('led', i, `#${[1, 3, 5].map((p) => Math.round(parseInt(rgb.slice(p, p + 2), 16) / 2).toString(16).padStart(2, '0')).join('')}`); });
  const half = L('#6E5737');   // #DBAD6D at half
  assert.ok(Math.abs(L(looks.look('led', 30)) - half) < 0.05);
});

test('nearest goes by the look, not the stock colour', () => {
  const looks = new Looks();
  assert.equal(looks.nearest('screen', hexToLab('#FF0000')), 71);
  looks.set('screen', 71, '#202020');
  looks.set('screen', 14, '#FF0000');
  assert.equal(looks.nearest('screen', hexToLab('#FF0000')), 14);
});

test('distinct: 28 that differ on Roto, and every other colour has one that looks like it', () => {
  const looks = new Looks(DEFAULT_LOOKS);
  for (const surface of ['screen', 'led']) {
    const lab = (i) => hexToLab(looks.look(surface, i));
    const few = looks.distinct(surface);
    assert.equal(new Set(few).size, 28);
    for (const i of few) for (const j of few) if (i !== j) assert.ok(distance(lab(i), lab(j)) > 0.09, `${surface} ${i} and ${j} look alike`);
    PALETTE.forEach((_, i) => assert.ok(few.some((j) => distance(lab(i), lab(j)) < 0.13), `${surface} ${i}: nothing like it`));
  }
});

test('distinct goes by the look: colours that look the same count once', () => {
  const looks = new Looks();
  const before = looks.distinct('led');
  for (let i = 0; i < PALETTE.length; i++) looks.set('led', i, i < 40 ? '#FF0000' : '#0000FF');
  assert.deepEqual(looks.distinct('led').map((i) => looks.look('led', i)), ['#FF0000', '#0000FF']);
  assert.notDeepEqual(looks.distinct('led'), before);
});

test('export and import give the same table; a bad file says why', () => {
  const looks = new Looks();
  looks.set('screen', 3, '#123456');
  looks.set('led', 82, '#654321');
  const again = new Looks(parseLooks(JSON.stringify(looks)));
  assert.deepEqual(again.toJSON(), looks.toJSON());
  assert.throws(() => parseLooks('{'), /not JSON/);
  assert.throws(() => parseLooks('{"type":"MIDI"}'), /not a table of matched colours/);
  assert.throws(() => parseLooks('null'), /not a table/);
  const file = (screen) => JSON.stringify({ type: 'roto-colours', version: 1, screen, led: {} });
  assert.throws(() => parseLooks(file({ 83: '#000000' })), /screen colour 83/);
  assert.throws(() => parseLooks(file({ 1: 'red' })), /screen colour 1: bad entry "red"/);
});

test('the table shipped is a good one', () => {
  const j = new Looks(DEFAULT_LOOKS).toJSON();
  assert.deepEqual(new Looks(parseLooks(JSON.stringify(j))).toJSON(), j);
});

test('a control\'s colour shows on the screen, a button\'s other two on its LED', () => {
  assert.deepEqual(['colorScheme', 'ledOnColor', 'ledOffColor'].map(surfaceOf), ['screen', 'led', 'led']);
});
