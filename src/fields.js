// What each control field means, when it applies, its range, and what one edit does to the others.
// One table drives the panel, the edit rules and the checks a file must pass.

import {
  KNOB_MODE, BUTTON_MODE, KNOB_TYPE, BUTTON_TYPE, MAX_STEPS, NAME_BYTES, STEP_NAME_COUNT, COLOUR_COUNT, NO_INDENT, NO_BANK,
  valueMax, is14Bit, nameBytes, clampName,
} from './model.js';

const isCC = (c) => c.controlMode === KNOB_MODE.CC7 || c.controlMode === KNOB_MODE.CC14;
const isNRPN = (c) => c.controlMode === KNOB_MODE.NRPN7 || c.controlMode === KNOB_MODE.NRPN14;
const knobStepped = (c) => c.hapticMode === KNOB_TYPE.STEP;
const buttonStepped = (c) => c.hapticMode === BUTTON_TYPE.TOGGLE && c.controlMode === BUTTON_MODE.CC7;

/**
 * The most steps a control can have: one per value from min to max, at most MAX_STEPS, and never under 2 (the fewest a
 * stepped control has): with min = max that's 2 steps on one value, which setField keeps and the checks accept.
 */
export const stepLimit = (c) => Math.max(2, Math.min(MAX_STEPS, Math.abs(c.maxValue - c.minValue) + 1));

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** MIDI note → name; middle C (60) = C3, as ROTO-SETUP shows it. */
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;

// A field: key (the JSON key), label (text or c => text), type (how it's edited), wire (what fits on the wire),
// min / max (numbers or c => number), when(c) (it applies; always if absent), and for some:
// options [[value, label]] (menu) · off / onValue (a value meaning "off", and the value turning it on sets) ·
// orZero (0 is allowed too) · hint(c) (a note under the field).
const NAME = { label: 'Name', type: 'name', wire: 'name' };
const colour = (key, label) => ({ key, label, type: 'colour', wire: 'byte', min: 0, max: COLOUR_COUNT - 1 });
const CHANNEL = { key: 'controlChannel', label: 'MIDI ch', type: 'int', wire: 'byte', min: 1, max: 16 };
const indent = (n) => ({
  key: `hapticIndent${n}`, label: `Indent ${n}`, type: 'indent', wire: 'byte', min: 0, max: 127, off: NO_INDENT, onValue: 64,
  when: (c) => c.hapticMode === KNOB_TYPE.KNOB,
});
const STEP_NAMES = { key: 'stepNames', label: 'Step names', type: 'names', wire: 'names' };

export const FIELDS = {
  knobs: [
    { key: 'controlName', ...NAME },
    colour('colorScheme', 'Colour'),
    CHANNEL,
    {
      key: 'controlMode', label: 'Mode', type: 'menu', wire: 'byte',
      options: [[KNOB_MODE.CC7, 'CC'], [KNOB_MODE.CC14, 'CC fine (14-bit)'], [KNOB_MODE.NRPN7, 'NRPN'], [KNOB_MODE.NRPN14, 'NRPN fine (14-bit)']],
    },
    {
      key: 'controlParam', label: (c) => (c.controlMode === KNOB_MODE.CC14 ? 'CC MSB' : 'CC'), type: 'int', wire: 'byte',
      min: 0, max: (c) => (c.controlMode === KNOB_MODE.CC14 ? 31 : 127), when: isCC,
      hint: (c) => (c.controlMode === KNOB_MODE.CC14 ? `LSB = CC ${c.controlParam + 32}` : ''),
    },
    { key: 'nrpnAddress', label: 'NRPN address', type: 'int', wire: 'u16', min: 0, max: 16383, when: isNRPN },
    {
      key: 'hapticMode', label: 'Type', type: 'menu', wire: 'byte',
      options: [[KNOB_TYPE.KNOB, 'Knob'], [KNOB_TYPE.STEP, 'Steps'], [KNOB_TYPE.CENTRE_INDENT, 'Centre indent']],
    },
    { key: 'minValue', label: 'Min', type: 'int', wire: 'u16', min: 0, max: (c) => valueMax(c.controlMode) },
    { key: 'maxValue', label: 'Max', type: 'int', wire: 'u16', min: 0, max: (c) => valueMax(c.controlMode) },
    indent(1),
    indent(2),
    { key: 'hapticSteps', label: 'Steps', type: 'int', wire: 'steps', min: 2, max: stepLimit, when: knobStepped },
    { ...STEP_NAMES, when: knobStepped },
  ],
  buttons: [
    { key: 'controlName', ...NAME },
    colour('colorScheme', 'Colour'),
    colour('ledOnColor', 'LED on'),
    colour('ledOffColor', 'LED off'),
    CHANNEL,
    {
      key: 'controlMode', label: 'Mode', type: 'menu', wire: 'byte',
      options: [[BUTTON_MODE.CC7, 'CC'], [BUTTON_MODE.PROGRAM, 'Program change'], [BUTTON_MODE.NOTE, 'Note']],
    },
    {
      key: 'controlParam', label: (c) => ({ [BUTTON_MODE.PROGRAM]: 'Program', [BUTTON_MODE.NOTE]: 'Note' }[c.controlMode] ?? 'CC'),
      type: 'int', wire: 'byte', min: 0, max: 127, hint: (c) => (c.controlMode === BUTTON_MODE.NOTE ? noteName(c.controlParam) : ''),
    },
    {
      key: 'nrpnAddress', label: 'Bank', type: 'bank', wire: 'u16', min: 0, max: 16383, off: NO_BANK, onValue: 0,
      when: (c) => c.controlMode === BUTTON_MODE.PROGRAM,
    },
    { key: 'hapticMode', label: 'Type', type: 'menu', wire: 'byte', options: [[BUTTON_TYPE.PUSH, 'Push'], [BUTTON_TYPE.TOGGLE, 'Toggle']] },
    { key: 'minValue', label: 'Off value', type: 'int', wire: 'u16', min: 0, max: 127 },
    { key: 'maxValue', label: 'On value', type: 'int', wire: 'u16', min: 0, max: 127 },
    { key: 'hapticSteps', label: 'Steps', type: 'int', wire: 'steps', min: 2, max: stepLimit, orZero: true, when: buttonStepped },
    { ...STEP_NAMES, when: buttonStepped },
  ],
};

const value = (v, c) => (typeof v === 'function' ? v(c) : v);
export const applies = (f, c) => !f.when || f.when(c);
export const labelOf = (f, c) => value(f.label, c);
export const rangeOf = (f, c) => [value(f.min, c), value(f.max, c)];
export const fieldOf = (kind, key) => FIELDS[kind]?.find((f) => f.key === key);

const WIRE_MAX = { byte: 0xff, u16: 0xffff, steps: MAX_STEPS };
const goodName = (s) => typeof s === 'string' && !s.includes('\0') && nameBytes(s) <= NAME_BYTES;
const allowed = (f, v) => (f.off !== undefined && v === f.off) || (f.orZero && v === 0);

/** What's wrong with one control (from a file): [] if nothing. Fields that apply keep to their range; the rest must fit the wire. */
export function checkControl(kind, c) {
  const problems = [];
  for (const f of FIELDS[kind]) {
    const v = c[f.key];
    const bad = (why) => problems.push(`${f.key} ${JSON.stringify(v)} ${why}`);
    if (f.wire === 'name') {
      if (!goodName(v)) bad(`isn't a name of up to ${NAME_BYTES} bytes`);
    } else if (f.wire === 'names') {
      if (!Array.isArray(v) || v.length !== STEP_NAME_COUNT || !v.every(goodName)) bad(`isn't ${STEP_NAME_COUNT} names of up to ${NAME_BYTES} bytes`);
    } else if (!Number.isInteger(v) || v < 0 || v > WIRE_MAX[f.wire]) {
      bad(`doesn't fit 0–${WIRE_MAX[f.wire]}`);
    } else if (!applies(f, c) || allowed(f, v)) {
      // fine
    } else if (f.type === 'menu') {
      if (!f.options.some(([o]) => o === v)) bad(`isn't one of ${f.options.map(([o]) => o).join(', ')}`);
    } else {
      const [min, max] = rangeOf(f, c);
      if (v < min || v > max) bad(`isn't ${min}–${max}`);
    }
  }
  return problems;
}

/** The control as Roto holds it: no step names past hapticSteps (a SET carries only that many). A new object. */
export function trimStepNames(c) {
  const stepNames = c.stepNames.map((n, i) => (i < c.hapticSteps ? n : ''));
  return { ...c, stepNames };
}

/** control with key set to value (clamped to its range), and the fields that depend on it brought in line. A new object. */
export function setField(kind, control, key, v) {
  const f = fieldOf(kind, key);
  if (!f) throw new TypeError(`unknown ${kind} field "${key}"`);
  const c = { ...control, stepNames: [...control.stepNames] };
  c[key] = clampValue(f, c, v);
  if (kind === 'knobs') knobFollows(control, c, key);
  else buttonFollows(c, key);
  return trimStepNames(c);
}

function clampValue(f, c, v) {
  if (f.wire === 'name') return clampName(v);
  if (f.wire === 'names') return Array.from({ length: STEP_NAME_COUNT }, (_, i) => clampName(v[i] ?? ''));
  if (f.type === 'menu') {
    if (!f.options.some(([o]) => o === v)) throw new RangeError(`${f.key} ${v} isn't one of ${f.options.map(([o]) => o).join(', ')}`);
    return v;
  }
  if (!Number.isFinite(v)) throw new RangeError(`${f.key} ${v} isn't a number`);
  const n = Math.round(v);
  if (allowed(f, n)) return n;
  const [min, max] = rangeOf(f, c);
  return Math.min(max, Math.max(min, n));
}

/** Entering steps (STEP / TOGGLE): 2, unless the count already fits. Leaving: 0. */
function stepsFollowType(c, stepped) {
  if (!stepped) c.hapticSteps = 0;
  else if (c.hapticSteps < 2 || c.hapticSteps > stepLimit(c)) c.hapticSteps = 2;
}

/** After min / max change: steps fit the range (0 on a button stays 0). */
function clampSteps(c, stepped) {
  if (stepped && c.hapticSteps) c.hapticSteps = Math.max(2, Math.min(c.hapticSteps, stepLimit(c)));
}

function knobFollows(before, c, key) {
  if (key === 'controlMode') {
    if (is14Bit(before.controlMode) !== is14Bit(c.controlMode)) {
      // as stock does: coarse → fine by v × 129 (127 → 16383), fine → coarse by v >> 7
      const scale = is14Bit(c.controlMode) ? (v) => Math.min(16383, v * 129) : (v) => v >> 7;
      c.minValue = scale(c.minValue);
      c.maxValue = scale(c.maxValue);
    }
    if (c.controlMode === KNOB_MODE.CC14 && c.controlParam > 31) c.controlParam = 0;
    if (!isNRPN(c)) c.nrpnAddress = 0;   // spec: unused outside NRPN, set to 0000
  }
  if (key === 'hapticMode') stepsFollowType(c, knobStepped(c));
  if (key === 'minValue' || key === 'maxValue' || key === 'controlMode') clampSteps(c, knobStepped(c));
}

function buttonFollows(c, key) {
  if (key === 'controlMode' && c.controlMode !== BUTTON_MODE.PROGRAM) c.nrpnAddress = NO_BANK;
  if (key === 'hapticMode') stepsFollowType(c, c.hapticMode === BUTTON_TYPE.TOGGLE);
  // back to CC: steps kept from before may not fit a range changed meanwhile
  if (key === 'minValue' || key === 'maxValue' || key === 'controlMode') clampSteps(c, buttonStepped(c));
}

/** A grid cell's second line: 'ch3 · CC 20', 'ch1 · CC 2/34' (fine: MSB/LSB), 'ch2 · NRPN 1200', 'ch10 · PC 5', 'ch10 · C1'. */
export function summary(kind, c) {
  const ch = `ch${c.controlChannel}`;
  if (kind === 'knobs') {
    if (c.controlMode === KNOB_MODE.CC7) return `${ch} · CC ${c.controlParam}`;
    if (c.controlMode === KNOB_MODE.CC14) return `${ch} · CC ${c.controlParam}/${c.controlParam + 32}`;
    return `${ch} · NRPN ${c.nrpnAddress}`;
  }
  if (c.controlMode === BUTTON_MODE.PROGRAM) return `${ch} · PC ${c.controlParam}`;
  if (c.controlMode === BUTTON_MODE.NOTE) return `${ch} · ${noteName(c.controlParam)}`;
  return `${ch} · CC ${c.controlParam}`;
}
