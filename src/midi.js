// Finding the control that was turned or pressed on Roto, from the MIDI it sends. No DOM, no Web MIDI here.

import { PAGE_SIZE, BUTTON_TYPE } from './model.js';
import { ALL_SLOTS, sameSlot } from './selection.js';
import { usedIn } from './bulk.js';
import { sends } from './distribute.js';

const HOLD_MS = 300;   // messages this close together are one gesture

/** Web MIDI's data (one message at a time) → what was sent. Keeps the NRPN address each channel has picked. */
export class MidiReader {
  constructor() {
    this.nrpn = new Map();   // channel → { msb, lsb }
  }

  /** [{ type, channel 1–16, number, value }]: what it may mean, the likeliest first. [] = nothing a control sends. */
  read(data) {
    const [status, a, b] = data;
    const channel = (status & 0x0f) + 1;
    switch (status & 0xf0) {
      case 0x80: case 0x90: return [{ type: 'note', channel, number: a, value: b }];
      case 0xc0: return [{ type: 'program', channel, number: a, value: a }];
      case 0xb0: break;
      default: return [];
    }
    const cc = { type: 'cc', channel, number: a, value: b };
    const at = this.nrpn.get(channel) ?? { msb: null, lsb: null };
    if (a === 99 || a === 98) this.nrpn.set(channel, { ...at, [a === 99 ? 'msb' : 'lsb']: b });
    if ((a === 6 || a === 38) && at.msb !== null && at.lsb !== null) return [{ type: 'nrpn', channel, number: at.msb * 128 + at.lsb, value: b }, cc];
    return [cc];
  }
}

/** A button on CC sends its off or on value, or with steps, one between. */
function buttonSends(c, value) {
  const [min, max] = [Math.min(c.minValue, c.maxValue), Math.max(c.minValue, c.maxValue)];
  if (c.hapticMode === BUTTON_TYPE.TOGGLE && c.hapticSteps) return value >= min && value <= max;
  return value === min || value === max;
}

function sent(kind, c, m) {
  const { type, fine } = sends(kind, c);
  if (m.type !== type || m.channel !== c.controlChannel) return false;
  if (type === 'nrpn') return m.number === c.nrpnAddress;
  if (m.number !== c.controlParam && !(fine && m.number === c.controlParam + 32)) return false;
  return !(kind === 'buttons' && type === 'cc') || buttonSends(c, m.value);
}

/** The slots that can have sent one of messages (the first that any did). page: the one Roto shows; null = not known: all. */
export function senders(setup, page, messages) {
  const used = usedIn(setup, ALL_SLOTS).filter((s) => page === null || Math.floor(s.index / PAGE_SIZE) === page);
  for (const m of messages) {
    const found = used.filter(({ kind, control }) => sent(kind, control, m)).map(({ kind, index }) => ({ kind, index }));
    if (found.length) return found;
  }
  return [];
}

/** Turns the stream of messages into picks. */
export class TouchPicker {
  constructor() {
    this.reader = new MidiReader();
    this.held = null;   // { slots, at }: the pick of the gesture going on
  }

  /**
   * The slots to select, or null: nothing found, or the same gesture still going on. While it does, a message another
   * control could have sent too (a fine CC's LSB, a knob passing a button's value) doesn't change the pick.
   */
  pick(setup, page, data, now) {
    const slots = senders(setup, page, this.reader.read(data));
    if (!slots.length) return null;
    const held = this.held && now - this.held.at < HOLD_MS && this.held.slots.every((h) => slots.some((s) => sameSlot(s, h)));
    this.held = { slots: held ? this.held.slots : slots, at: now };
    return held ? null : slots;
  }
}
