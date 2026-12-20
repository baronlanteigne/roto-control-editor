// What is selected in the grid: any mix of knobs and buttons. No DOM.
// The grid has 8 rows of 8: page 1's knobs, page 1's buttons, page 2's knobs, …

import { CONTROL_COUNT, PAGE_SIZE } from './model.js';

export const GRID_ROWS = (CONTROL_COUNT / PAGE_SIZE) * 2;
export const rowOf = ({ kind, index }) => Math.floor(index / PAGE_SIZE) * 2 + (kind === 'buttons' ? 1 : 0);
export const colOf = ({ index }) => index % PAGE_SIZE;
export const slotAt = (row, col) => ({ kind: row % 2 ? 'buttons' : 'knobs', index: Math.floor(row / 2) * PAGE_SIZE + col });
export const sameSlot = (a, b) => a.kind === b.kind && a.index === b.index;

/** Every slot, in reading order. */
export const ALL_SLOTS = Array.from({ length: GRID_ROWS * PAGE_SIZE }, (_, i) => slotAt(Math.floor(i / PAGE_SIZE), i % PAGE_SIZE));

const clamp = (v, max) => Math.min(max, Math.max(0, v));
const between = (v, a, b) => v >= Math.min(a, b) && v <= Math.max(a, b);

/** From a to b: two of a kind = the run of that kind (knob 3 to knob 12); a knob and a button = the block of the grid between them. */
export function slotsBetween(a, b) {
  if (a.kind === b.kind) return ALL_SLOTS.filter((s) => s.kind === a.kind && between(s.index, a.index, b.index));
  return ALL_SLOTS.filter((s) => between(rowOf(s), rowOf(a), rowOf(b)) && between(colOf(s), colOf(a), colOf(b)));
}

/** Never empty. lead: the slot last clicked, where arrows start and Esc goes back to. anchor: where Shift runs start. */
export class Selection {
  constructor() {
    this.set([slotAt(0, 0)]);
  }

  /** These slots; the first one leads. An empty list changes nothing. */
  set(slots) {
    if (!slots.length) return;
    this.slots = ALL_SLOTS.filter((s) => slots.some((x) => sameSlot(x, s)));   // reading order
    this.lead = this.anchor = { ...slots[0] };
  }

  has(slot) {
    return this.slots.some((s) => sameSlot(s, slot));
  }

  get size() {
    return this.slots.length;
  }

  /** A click: alone = that slot; Ctrl = in or out; Shift = from the anchor to it. */
  click(slot, { shift = false, ctrl = false } = {}) {
    if (shift) {
      this.slots = slotsBetween(this.anchor, slot);
      this.lead = { ...slot };
    } else if (ctrl && this.has(slot)) {
      if (this.size === 1) return;
      this.slots = this.slots.filter((s) => !sameSlot(s, slot));
      if (sameSlot(this.lead, slot)) this.lead = { ...this.slots[0] };
      this.anchor = { ...this.lead };
    } else if (ctrl) {
      this.set([slot, ...this.slots]);
    } else {
      this.set([slot]);
    }
  }

  all() {
    this.slots = [...ALL_SLOTS];
  }

  /** Back to the lead alone (Esc). */
  one() {
    this.set([this.lead]);
  }

  /** Only the knobs, or only the buttons, of what is selected. */
  only(kind) {
    const slots = this.slots.filter((s) => s.kind === kind);
    this.set(this.lead.kind === kind ? [this.lead, ...slots] : slots);
  }

  /** An arrow key, from the lead. */
  move(key, { shift = false } = {}) {
    const dx = { ArrowLeft: -1, ArrowRight: 1 }[key] ?? 0;
    const dy = { ArrowUp: -1, ArrowDown: 1 }[key] ?? 0;
    this.click(slotAt(clamp(rowOf(this.lead) + dy, GRID_ROWS - 1), clamp(colOf(this.lead) + dx, PAGE_SIZE - 1)), { shift });
  }
}
