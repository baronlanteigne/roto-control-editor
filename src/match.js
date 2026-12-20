// Matching the palette by eye: 8 colours at a time on page 1 of a spare setup, knob screens and button LEDs. No DOM.

import { PALETTE } from './palette.js';
import { hexToLab, distance } from './colour.js';
import { defaultKnob, defaultButton, defaultSetupName, PAGE_SIZE } from './model.js';

/**
 * The palette in the order it's matched: each colour the farthest from all before it. So the first rounds cover the whole
 * range, and the estimates for the rest (Looks) are good early on.
 */
export const ORDER = (() => {
  const labs = PALETTE.map(({ rgb }) => hexToLab(rgb));
  const order = [1];   // Roto's default colour first
  const gap = labs.map((p) => distance(p, labs[1]));
  while (order.length < labs.length) {
    const next = gap.indexOf(Math.max(...gap));
    order.push(next);
    labs.forEach((p, i) => { gap[i] = order.includes(i) ? -1 : Math.min(gap[i], distance(p, labs[next])); });
  }
  return order;
})();

export const ROUNDS = Math.ceil(ORDER.length / PAGE_SIZE);
export const coloursOf = (round) => ORDER.slice(round * PAGE_SIZE, (round + 1) * PAGE_SIZE);

/**
 * What page 1 shows in a round (for Editor.preview): colour n on knob n's screen, and on button n's screen and LED. The
 * LED has it both on and off, so a press changes nothing. Past the last colour: cleared.
 */
export function roundItems(round) {
  const colours = coloursOf(round);
  return Array.from({ length: PAGE_SIZE }, (_, index) => index).flatMap((index) => {
    const c = colours[index];
    const knob = c === undefined ? null : { ...defaultKnob(index), controlName: `COLOUR ${c}`, colorScheme: c };
    const button = c === undefined ? null : { ...defaultButton(index), controlName: `LED ${c}`, colorScheme: c, ledOnColor: c, ledOffColor: c };
    return [{ kind: 'knobs', index, as: () => knob }, { kind: 'buttons', index, as: () => button }];
  });
}

/** The first round with a colour not matched yet on one of the surfaces; 0 if all are. */
export function firstOpenRound(looks) {
  const open = ORDER.findIndex((i) => !looks.isMatched('screen', i) || !looks.isMatched('led', i));
  return open < 0 ? 0 : Math.floor(open / PAGE_SIZE);
}

/** The setup to offer: the last one nobody named. Null if all have names. */
export function spareSetup(names) {
  for (let i = names.length - 1; i >= 0; i--) if (names[i] === defaultSetupName(i)) return i;
  return null;
}
