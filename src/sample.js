import {
  defaultKnob, defaultButton, emptySetup, KNOB_MODE, KNOB_TYPE, BUTTON_MODE, BUTTON_TYPE, STEP_NAME_COUNT,
} from './model.js';

const steps = (...names) => [...names, ...Array(STEP_NAME_COUNT - names.length).fill('')];

/** A MIDI setup using every kind of control: setup 1 of the demo Roto, and the tests' fixture. */
export function sampleSetup() {
  const s = emptySetup(0);
  s.name = 'demo';
  const knob = (i, fields) => { s.knobs[i] = { ...defaultKnob(i), ...fields }; };
  const button = (i, fields) => { s.buttons[i] = { ...defaultButton(i), ...fields }; };
  knob(0, { controlParam: 20, controlName: 'Cutoff' });
  knob(1, { controlMode: KNOB_MODE.CC14, controlParam: 2, maxValue: 16383, controlName: 'Res fine', colorScheme: 21, hapticIndent1: 64 });
  knob(2, { controlMode: KNOB_MODE.NRPN14, controlChannel: 2, nrpnAddress: 1200, maxValue: 16383, controlName: 'NRPN 1200', colorScheme: 9, hapticMode: KNOB_TYPE.CENTRE_INDENT });
  knob(3, { controlChannel: 3, controlParam: 30, controlName: 'Wave', colorScheme: 13, hapticMode: KNOB_TYPE.STEP, hapticSteps: 4, stepNames: steps('sine', 'tri', 'saw', 'square') });
  knob(4, { controlMode: KNOB_MODE.NRPN7, controlChannel: 4, nrpnAddress: 300, controlName: 'NRPN 300', colorScheme: 30 });
  knob(8, { controlParam: 40, controlName: 'Page 2' });
  knob(31, { controlParam: 127, controlName: 'densit é' });
  button(0, { controlParam: 64, controlName: 'Hold' });
  button(1, { controlParam: 65, maxValue: 2, controlName: 'Range', hapticMode: BUTTON_TYPE.TOGGLE, hapticSteps: 3, stepNames: steps('low', 'mid', 'high') });
  button(2, { controlMode: BUTTON_MODE.PROGRAM, controlChannel: 10, controlParam: 5, nrpnAddress: 3, controlName: 'Prog 5' });
  button(3, { controlMode: BUTTON_MODE.NOTE, controlChannel: 10, controlParam: 36, controlName: 'Kick', ledOnColor: 0 });
  return s;
}
