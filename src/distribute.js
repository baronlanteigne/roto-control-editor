// Distribute: numbers given to the selected controls in a row, from a start value. After compagnon's Renumber CCs. No DOM.

import { KNOB_MODE, BUTTON_MODE, PAGE_SIZE } from './model.js';
import { setField } from './fields.js';
import { ALL_SLOTS, rowOf, colOf, sameSlot } from './selection.js';
import { usedIn } from './bulk.js';

/** What a control sends: { type: 'cc' | 'nrpn' | 'note' | 'program', fine (14-bit CC: n and n + 32) }. */
export function sends(kind, c) {
  if (kind === 'knobs') {
    if (c.controlMode === KNOB_MODE.NRPN7 || c.controlMode === KNOB_MODE.NRPN14) return { type: 'nrpn', fine: false };
    return { type: 'cc', fine: c.controlMode === KNOB_MODE.CC14 };
  }
  if (c.controlMode === BUTTON_MODE.NOTE) return { type: 'note', fine: false };
  if (c.controlMode === BUTTON_MODE.PROGRAM) return { type: 'program', fine: false };
  return { type: 'cc', fine: false };
}

export const WHAT = {
  cc: { label: 'CC', key: 'controlParam', min: 0, max: 127 },
  nrpn: { label: 'NRPN address', key: 'nrpnAddress', min: 0, max: 16383 },
  note: { label: 'Note', key: 'controlParam', min: 0, max: 127 },
  program: { label: 'Program', key: 'controlParam', min: 0, max: 127 },
  controlChannel: { label: 'MIDI channel', key: 'controlChannel', min: 1, max: 16 },
};

/** What can be distributed over items: the types they send, then the channel. */
export function choices(items) {
  const types = new Set(items.map(({ kind, control }) => sends(kind, control).type));
  return Object.keys(WHAT).filter((w) => types.has(w) || w === 'controlChannel');
}

const ORDER = {
  rows: (s) => rowOf(s) * PAGE_SIZE + colOf(s),                                   // P1 knobs, P1 buttons, P2 knobs, …
  kinds: (s) => (s.kind === 'buttons' ? 100 : 0) + s.index,                       // every knob, then every button
  columns: (s) => colOf(s) * 100 + rowOf(s),                                      // down the pages, column by column
};

/** CCs with a meaning of their own in MIDI: Bank Select, data entry and (N)RPN, channel mode. */
export const reservedCC = (n) => [0, 32, 6, 38, 98, 99, 100, 101].includes(n) || n >= 120;

/**
 * { changes, given: [{ kind, index, channel, n }], ranOut: [slot], other, shared, reserved }.
 * Counts per MIDI channel: controls on another channel start again from start. Within a run no number is given twice on
 * a channel (a fine CC takes n and n + 32). skipUsed: nor one that a control left out has there. Those that send
 * something else are left alone (other); so are those numbers ran out for (ranOut).
 * shared: numbers given that a control left out has too. reserved: CCs given that mean something else in MIDI.
 */
export function distribute(setup, slots, { what, start, step = 1, order = 'rows', skipUsed = true }) {
  const { key, max } = WHAT[what];
  const selected = usedIn(setup, slots).sort((a, b) => ORDER[order](a) - ORDER[order](b));
  const mine = selected.filter(({ kind, control }) => what === 'controlChannel' || sends(kind, control).type === what);
  const out = { changes: [], given: [], ranOut: [], other: selected.length - mine.length, shared: 0, reserved: [] };
  const id = (ch, n) => `${ch}:${n}`;
  const taken = new Set();
  const others = new Set();
  if (what !== 'controlChannel') {
    for (const s of usedIn(setup, ALL_SLOTS)) {
      const { type, fine } = sends(s.kind, s.control);
      if (type !== what || mine.some((m) => sameSlot(m, s))) continue;
      others.add(id(s.control.controlChannel, s.control[key]));
      if (fine) others.add(id(s.control.controlChannel, s.control[key] + 32));
    }
  }
  const next = new Map();
  for (const { kind, index, control } of mine) {
    const ch = what === 'controlChannel' ? 'all' : control.controlChannel;
    const fine = what === 'cc' && sends(kind, control).fine;
    const limit = fine ? 31 : max;
    const numbers = (n) => (fine ? [n, n + 32] : [n]);
    const free = (n) => numbers(n).every((x) => !taken.has(id(ch, x)) && !(skipUsed && others.has(id(ch, x))));
    let n = next.get(ch) ?? start;
    if (what !== 'controlChannel') while (n <= limit && !free(n)) n++;
    if (n > limit) {
      out.ranOut.push({ kind, index });
      continue;
    }
    next.set(ch, n + step);
    for (const x of numbers(n)) {
      taken.add(id(ch, x));
      if (others.has(id(ch, x))) out.shared++;
      if (what === 'cc' && reservedCC(x)) out.reserved.push(x);
    }
    out.given.push({ kind, index, channel: ch, n });
    out.changes.push({ kind, index, control: setField(kind, control, key, n) });
  }
  return out;
}
