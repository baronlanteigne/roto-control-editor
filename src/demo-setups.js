// The Demo's setups: what a Roto in use could hold. The tests use sample.js, so these can change freely. No DOM.

import { emptySetup, defaultKnob, defaultButton, KNOB_MODE, KNOB_TYPE, BUTTON_MODE, BUTTON_TYPE, PAGE_SIZE, STEP_NAME_COUNT } from './model.js';
import { Looks } from './looks.js';
import { DEFAULT_LOOKS } from './looks-default.js';
import { LIBRARY } from './scheme.js';
import { hexToLab } from './colour.js';

const looks = new Looks(DEFAULT_LOOKS);
const steps = (...names) => ({ hapticSteps: names.length, stepNames: [...names, ...Array(STEP_NAME_COUNT - names.length).fill('')] });
const stepKnob = (controlName, ...names) => ({ controlName, hapticMode: KNOB_TYPE.STEP, ...steps(...names) });
const centre = (controlName) => ({ controlName, hapticMode: KNOB_TYPE.CENTRE_INDENT });
const toggle = (controlName) => ({ controlName, hapticMode: BUTTON_TYPE.TOGGLE });
const fine = { controlMode: KNOB_MODE.CC14, maxValue: 16383 };

/** pages: up to 4 of { knobs, buttons }: names, or fields; null = unused. CCs go up from cc, one per control. */
function build(index, name, channel, palette, cc, pages) {
  const s = { ...emptySetup(index), name };
  const colours = LIBRARY.find(([title]) => title === palette)[2].map(hexToLab);
  const put = (kind, make, page, items) => items.forEach((item, i) => {
    if (item === null) return;
    const at = page * PAGE_SIZE + i;
    const colour = colours[(page * 2 + i) % colours.length];
    const control = { ...make(at), controlChannel: channel, controlParam: cc, colorScheme: looks.nearest('screen', colour), ...(typeof item === 'string' ? { controlName: item } : item) };
    if (kind === 'buttons') control.ledOnColor = looks.nearest('led', colour);
    if (control.controlParam === cc) cc++;
    s[kind][at] = control;
  });
  pages.forEach(({ knobs = [], buttons = [] }, page) => {
    put('knobs', defaultKnob, page, knobs);
    put('buttons', defaultButton, page, buttons);
  });
  return s;
}

const pads = (names, note) => names.map((controlName, i) => ({ controlName, controlMode: BUTTON_MODE.NOTE, controlParam: note + i }));

/** Setups 2–4 of the Demo; setup 1 is the sample. */
export function demoSetups() {
  return [
    build(1, 'POLY SYNTH', 2, 'Tailwind 500', 44, [
      {
        knobs: [{ controlName: 'Cutoff', ...fine, controlParam: 10 }, 'Resonance', 'Env amount', 'Drive', 'Attack', 'Decay', 'Sustain', 'Release'],
        buttons: [toggle('Sync'), toggle('Ring mod'), toggle('Glide'), toggle('Mono'), 'Retrigger', null, null, 'Panic'],
      },
      { knobs: [stepKnob('Osc 1', 'sine', 'tri', 'saw', 'square'), centre('Tune 1'), 'Shape 1', stepKnob('Osc 2', 'sine', 'tri', 'saw', 'square'), centre('Tune 2'), 'Shape 2', 'Mix', 'Noise'] },
      {
        knobs: ['LFO 1 rate', 'LFO 1 depth', 'LFO 2 rate', 'LFO 2 depth', centre('Pan'), 'Chorus', 'Delay', 'Reverb'],
        buttons: [toggle('LFO 1 sync'), null, toggle('LFO 2 sync'), null, null, toggle('Chorus'), toggle('Delay'), toggle('Reverb')],
      },
    ]),
    build(2, 'MIXER', 1, 'Spectral (ColorBrewer)', 20, [
      { knobs: ['Kick', 'Snare', 'Hats', 'Perc', 'Bass', 'Keys', 'Lead', 'Voice'], buttons: Array.from({ length: 8 }, (_, i) => toggle(`Mute ${i + 1}`)) },
      { knobs: Array.from({ length: 8 }, (_, i) => centre(`Pan ${i + 1}`)) },
      { knobs: Array.from({ length: 8 }, (_, i) => `Send ${i + 1}`) },
    ]),
    build(3, 'DRUMS', 10, 'Catppuccin (pastel)', 70, [
      { knobs: ['Kick tune', 'Kick decay', 'Snare tune', 'Snare snap', 'Hat decay', 'Clap tone', 'Tom tune', 'Drive'], buttons: pads(['Kick', 'Rim', 'Snare', 'Clap', 'Tom', 'Hat', 'Tom hi', 'Open hat'], 36) },
    ]),
  ];
}
