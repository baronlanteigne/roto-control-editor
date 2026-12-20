import { PALETTE, pickerCell } from '../src/palette.js';
import { el } from './dom.js';
import { looks } from './looks.js';

const DWELL_MS = 200;   // the pointer stays this long before Roto shows a colour: each one is a write that Roto saves
const FEWER_KEY = 'roto-fewer-colours';
const options = { stock: false, onRoto: true, fewer: keptFewer() };   // kept between openings; fewer, in this browser
let shown = null;

function keptFewer() {
  try {
    return localStorage.getItem(FEWER_KEY) === '1';
  } catch {
    return false;   // storage off
  }
}

function keepFewer() {
  try {
    localStorage.setItem(FEWER_KEY, options.fewer ? '1' : '0');
  } catch { /* until the page closes, then */ }
}

/**
 * The 83 colours under anchor, the stock 14-column layout, as they look on Roto's screens or LEDs (surface). Or fewer: those
 * that differ most there, and the present one. A click → commit(index). hover(index): the pointer rests on one; hover(null): it's over. Esc or a click elsewhere closes it.
 */
export function openPicker(anchor, value, surface, commit, hover) {
  closePicker();
  const box = el('div', { className: 'picker', role: 'dialog' });
  box.setAttribute('aria-label', 'Colour');
  let timer = 0;
  let hovering = false;
  const rest = (i) => {
    clearTimeout(timer);
    if (i !== null && options.onRoto) timer = setTimeout(() => { hovering = true; hover(i); }, DWELL_MS);
    if (i === null && hovering) {
      hovering = false;
      hover(null);
    }
  };
  const swatches = PALETTE.map(({ rgb }, i) => {
    const b = el('button', { type: 'button', title: `${i} · stock ${rgb}`, onclick: () => { commit(i); closePicker(); } });   // in this order: Roto shows it already
    b.classList.toggle('on', i === value);
    b.onpointerenter = () => rest(i);
    return b;
  });
  const paint = () => swatches.forEach((b, i) => { b.style.background = options.stock ? PALETTE[i].rgb : looks.look(surface, i); });
  const grid = el('div', { className: 'colours', onpointerleave: () => rest(null) });
  const arrange = () => {
    const few = options.fewer ? looks.distinct(surface) : PALETTE.map((_, i) => i);
    if (value !== undefined && swatches[value] && !few.includes(value)) few.push(value);
    few.forEach((i, at) => {
      const { row, column } = pickerCell(at);
      Object.assign(swatches[i].style, { gridRow: String(row + 1), gridColumn: String(column + 1) });
    });
    grid.replaceChildren(...few.map((i) => swatches[i]));
  };
  const place = () => {
    const r = anchor.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(r.bottom + 4, innerHeight - box.offsetHeight - 8))}px`;
  };
  const check = (key, text, title, then) => {
    const i = el('input', { type: 'checkbox', checked: options[key], onchange: () => { options[key] = i.checked; then(); } });
    return el('label', { className: 'check', title }, i, text);
  };
  box.append(grid, el('div', { className: 'pair' },
    check('fewer', 'Fewer colours', 'Only those that look clearly different on Roto', () => { rest(null); keepFewer(); arrange(); place(); }),
    check('onRoto', 'Show on Roto', 'Rest on a colour: the selected controls show it on Roto, until you leave', () => rest(null)),
    check('stock', 'Stock colours', 'As in ROTO-SETUP, instead of how they look on Roto', paint)));
  arrange();
  paint();
  document.body.append(box);
  place();
  // Added at once, so closePicker always takes it away again. A press on the opener isn't "away" (the opening press, or one
  // that opens it again).
  const away = (e) => { if (!box.contains(e.target) && !anchor.contains(e.target)) closePicker(); };
  const keys = (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();   // this Esc closes the picker only: the page's own would drop the selection
    closePicker();
    anchor.focus();
  };
  document.addEventListener('pointerdown', away);
  document.addEventListener('keydown', keys);
  shown = { box, away, keys, rest };
  box.querySelector('.on')?.focus();
}

export function closePicker() {
  if (!shown) return;
  const { box, away, keys, rest } = shown;
  shown = null;
  box.remove();
  document.removeEventListener('pointerdown', away);
  document.removeEventListener('keydown', keys);
  rest(null);
}
