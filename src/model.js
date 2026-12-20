// ROTO-CONTROL MIDI setups. Field names = ROTO-SETUP's .json keys = Serial API fields.

export const SETUP_COUNT = 64;
export const CONTROL_COUNT = 32;     // per setup and per kind: 4 pages × 8
export const PAGE_SIZE = 8;
export const NAME_BYTES = 12;        // UTF-8 bytes; 13 with the NUL on the wire
export const STEP_NAME_COUNT = 16;
export const MAX_STEPS = 16;         // MIDI setups (PLUGIN knobs allow 24)
export const COLOUR_COUNT = 83;
export const NO_INDENT = 255;
export const NO_BANK = 65535;

export const KNOB_MODE = { CC7: 0, CC14: 1, NRPN7: 2, NRPN14: 3 };
export const BUTTON_MODE = { CC7: 0, PROGRAM: 4, NOTE: 5 };
export const KNOB_TYPE = { KNOB: 0, STEP: 1, CENTRE_INDENT: 2 };
export const BUTTON_TYPE = { PUSH: 0, TOGGLE: 1 };

export const KNOB_KEYS = [
  'controlIndex', 'controlMode', 'controlChannel', 'controlParam', 'nrpnAddress', 'minValue', 'maxValue',
  'controlName', 'colorScheme', 'hapticMode', 'hapticIndent1', 'hapticIndent2', 'hapticSteps', 'stepNames',
];
export const BUTTON_KEYS = [
  'controlIndex', 'controlMode', 'controlChannel', 'controlParam', 'nrpnAddress', 'minValue', 'maxValue',
  'controlName', 'colorScheme', 'ledOnColor', 'ledOffColor', 'hapticMode', 'hapticSteps', 'stepNames',
];

const blankStepNames = () => Array(STEP_NAME_COUNT).fill('');

/** A new knob as ROTO-SETUP makes one (keys in its file order). */
export function defaultKnob(index) {
  return {
    controlIndex: index, controlMode: KNOB_MODE.CC7, controlChannel: 1, controlParam: 0, nrpnAddress: 0,
    minValue: 0, maxValue: 127, controlName: `KNOB ${index + 1}`, colorScheme: 1, hapticMode: KNOB_TYPE.KNOB,
    hapticIndent1: NO_INDENT, hapticIndent2: NO_INDENT, hapticSteps: 0, stepNames: blankStepNames(),
  };
}

/** A new button as ROTO-SETUP makes one (keys in its file order). */
export function defaultButton(index) {
  return {
    controlIndex: index, controlMode: BUTTON_MODE.CC7, controlChannel: 1, controlParam: 0, nrpnAddress: NO_BANK,
    minValue: 0, maxValue: 127, controlName: `BUTTON ${index + 1}`, colorScheme: 1, ledOnColor: 14,
    ledOffColor: 70, hapticMode: BUTTON_TYPE.PUSH, hapticSteps: 0, stepNames: blankStepNames(),
  };
}

/** "SETUP 01" … "SETUP 64": Roto's name for a setup nobody named. */
export const defaultSetupName = (index) => `SETUP ${String(index + 1).padStart(2, '0')}`;

/** A setup with no controls. knobs / buttons: 32 slots each, null = unused. extra: unknown file keys. */
export function emptySetup(index) {
  return {
    index,
    name: defaultSetupName(index),
    knobs: Array(CONTROL_COUNT).fill(null),
    buttons: Array(CONTROL_COUNT).fill(null),
    extra: {},
  };
}

export const pageOf = (controlIndex) => Math.floor(controlIndex / PAGE_SIZE);
export const is14Bit = (knobMode) => knobMode === KNOB_MODE.CC14 || knobMode === KNOB_MODE.NRPN14;
export const valueMax = (knobMode) => (is14Bit(knobMode) ? 16383 : 127);
export const nameBytes = (text) => new TextEncoder().encode(text).length;

/** text as Roto stores it: at most NAME_BYTES of UTF-8, cut on a character boundary; NULs taken out. */
export function clampName(text) {
  const chars = [...String(text ?? '').replace(/\0/g, '')].slice(0, NAME_BYTES);   // a character is 1 byte or more
  while (nameBytes(chars.join('')) > NAME_BYTES) chars.pop();
  return chars.join('');
}
