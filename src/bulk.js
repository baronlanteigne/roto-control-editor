// Edits to several controls at once. No DOM. Each returns changes for editor.edit: one undo step, one write.

import { CONTROL_COUNT, defaultKnob, defaultButton } from './model.js';
import { FIELDS, applies, fieldOf, labelOf, rangeOf, setField } from './fields.js';
import { ALL_SLOTS } from './selection.js';

/** The slots in use, with their control: [{ kind, index, control }]. */
export const usedIn = (setup, slots) => slots
  .map(({ kind, index }) => ({ kind, index, control: setup[kind][index] })).filter((s) => s.control);

const alike = (f, a, g, b) => f.type === g.type && labelOf(f, a) === labelOf(g, b) && JSON.stringify(f.options) === JSON.stringify(g.options);

/**
 * The fields every control of items has, meaning the same on all: same key, label and choices. So CC and CC MSB aren't
 * shared, nor a knob's Type and a button's. Step names aren't offered for several.
 * [{ field, like, value, range }]: value undefined = mixed; like = a control to ask the field about; range = the widest.
 */
export function sharedFields(items) {
  if (!items.length) return [];
  const [first] = items;
  const out = [];
  for (const f of FIELDS[first.kind]) {
    if (f.type === 'names') continue;
    const all = items.every(({ kind, control }) => {
      const g = fieldOf(kind, f.key);
      return g && applies(g, control) && alike(f, first.control, g, control);
    });
    if (!all) continue;
    const v = first.control[f.key];
    const ranges = f.min === undefined ? [] : items.map(({ kind, control }) => rangeOf(fieldOf(kind, f.key), control));
    out.push({
      field: f,
      like: first.control,
      value: items.every(({ control }) => control[f.key] === v) ? v : undefined,
      range: ranges.length ? [Math.min(...ranges.map((r) => r[0])), Math.max(...ranges.map((r) => r[1]))] : null,
    });
  }
  return out;
}

/** key = v on every control of items (each clamps it to its own range). */
export const setShared = (items, key, v) => items.map(({ kind, index, control }) => ({ kind, index, control: setField(kind, control, key, v) }));

/** Every slot of slots in use, cleared. */
export const clearSlots = (setup, slots) => usedIn(setup, slots).map(({ kind, index }) => ({ kind, index, control: null }));

/** The channels a setup's controls use, the most used first. */
export function channelsOf(setup) {
  const count = new Map();
  for (const { control } of usedIn(setup, ALL_SLOTS)) count.set(control.controlChannel, (count.get(control.controlChannel) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([channel]) => channel);
}

/** A new control takes the channel most of the setup is on. */
export function newControl(setup, kind, index) {
  const c = kind === 'knobs' ? defaultKnob(index) : defaultButton(index);
  return { ...c, controlChannel: channelsOf(setup)[0] ?? c.controlChannel };
}

/** A new control in every slot of slots that has none. */
export const fillUnused = (setup, slots) => slots.filter(({ kind, index }) => !setup[kind][index])
  .map(({ kind, index }) => ({ kind, index, control: newControl(setup, kind, index) }));

/**
 * What Ctrl+C takes: the controls in use among slots, and where the copy starts (the lowest position selected, used or
 * not, so a whole setup pastes back in place). Null if none is in use.
 */
export function copySlots(setup, slots) {
  const items = usedIn(setup, slots).map((s) => structuredClone(s));
  return items.length ? { from: Math.min(...slots.map((s) => s.index)), items } : null;
}

/**
 * One control copied: onto every selected slot of its kind. Several: in the same arrangement, starting at the lowest
 * position selected; knob n and button n stay together. Slots the copy had unused are left as they are.
 * { changes, left }: left = how many didn't fit (past position 32, or no slot of that kind selected).
 */
export function paste(clip, slots) {
  const put = (kind, index, control) => ({ kind, index, control: { ...structuredClone(control), controlIndex: index } });
  if (clip.items.length === 1) {
    const [{ kind, control }] = clip.items;
    const changes = slots.filter((s) => s.kind === kind).map((s) => put(kind, s.index, control));
    return { changes, left: changes.length ? 0 : 1 };
  }
  const shift = Math.min(...slots.map((s) => s.index)) - clip.from;
  const changes = clip.items.filter((s) => s.index + shift < CONTROL_COUNT).map((s) => put(s.kind, s.index + shift, s.control));
  return { changes, left: clip.items.length - changes.length };
}
