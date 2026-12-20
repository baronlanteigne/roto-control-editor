// How each palette colour looks on Roto, matched by eye: one table for its screens, one for its LEDs. No DOM.

import { PALETTE } from './palette.js';
import { hexToLab, labToHex, distance, isHex } from './colour.js';

export const SURFACES = ['screen', 'led'];

/** Where a control's colour field shows. */
export const surfaceOf = (key) => (key === 'colorScheme' ? 'screen' : 'led');

const STOCK = PALETTE.map(({ rgb }) => hexToLab(rgb));
const PULL = 44;        // how much an estimate stays at the stock colour: one match 0.15 away moves it halfway
const FILE_TYPE = 'roto-colours';
const none = () => Array(PALETTE.length).fill(null);

export class Looks {
  /** table: { screen: { index: '#RRGGBB' }, led: { … } }, the matched ones only (as toJSON gives). */
  constructor(table = {}) {
    this.version = 0;   // goes up with every change: what is drawn from the table compares it
    this.load(table);
  }

  load(table) {
    this.matched = Object.fromEntries(SURFACES.map((s) => [s, none()]));
    for (const s of SURFACES) for (const [i, hex] of Object.entries(table[s] ?? {})) this.matched[s][i] = hex.toUpperCase();
    this._changed();
  }

  /** Colour i matched as hex on a surface; null = not matched any more. */
  set(surface, i, hex) {
    this.matched[surface][i] = hex && hex.toUpperCase();
    this._changed();
  }

  isMatched(surface, i) { return this.matched[surface][i] !== null; }

  count(surface) { return this.matched[surface].filter(Boolean).length; }

  /** What colour i looks like: as matched, or an estimate from the colours matched near it. Stock if none is matched. */
  look(surface, i) {
    if (!PALETTE[i]) return null;
    this.cache[surface] ??= PALETTE.map((_, n) => this.matched[surface][n] ?? this._estimate(surface, n));
    return this.cache[surface][i];
  }

  /** The colour that looks most like lab (OKLab) on a surface: its index. */
  nearest(surface, lab) {
    this.labs[surface] ??= PALETTE.map((_, i) => hexToLab(this.look(surface, i)));
    let best = 0;
    this.labs[surface].forEach((p, i) => { if (distance(p, lab) < distance(this.labs[surface][best], lab)) best = i; });
    return best;
  }

  /** The stock colour, moved as the matched ones moved from theirs: the nearer, the more it counts. */
  _estimate(surface, i) {
    const at = this.matched[surface].flatMap((hex, n) => (hex ? [n] : []));
    if (!at.length) return PALETTE[i].rgb;
    let total = PULL;
    const move = [0, 0, 0];
    for (const n of at) {
      const w = 1 / (distance(STOCK[i], STOCK[n]) ** 2 + 1e-6);
      const to = hexToLab(this.matched[surface][n]);
      total += w;
      move.forEach((_, k) => { move[k] += w * (to[k] - STOCK[n][k]); });
    }
    return labToHex(STOCK[i].map((v, k) => v + move[k] / total));
  }

  _changed() {
    this.version++;
    this.cache = {};
    this.labs = {};
  }

  toJSON() {
    const table = (s) => Object.fromEntries(this.matched[s].flatMap((hex, i) => (hex ? [[i, hex]] : [])));
    return { type: FILE_TYPE, version: 1, screen: table('screen'), led: table('led') };
  }
}

/** An exported table's text → what Looks takes. Throws with a message for people. */
export function parseLooks(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch (e) {
    throw new Error(`not JSON: ${e.message}`);
  }
  if (j?.type !== FILE_TYPE) throw new Error('not a table of matched colours');
  if (j.version !== 1) throw new Error(`unsupported table version ${j.version}`);
  for (const s of SURFACES) {
    if (!j[s] || typeof j[s] !== 'object') throw new Error(`no ${s} colours in it`);
    for (const [i, hex] of Object.entries(j[s])) {
      if (!/^\d+$/.test(i) || !PALETTE[i] || !isHex(hex)) throw new Error(`${s} colour ${i}: bad entry ${JSON.stringify(hex)}`);
    }
  }
  return { screen: j.screen, led: j.led };
}
