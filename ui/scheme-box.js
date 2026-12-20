// "Colour scheme" in the panel: a gradient, a harmony or a palette over the selected controls.

import { scheme, HARMONIES, LIBRARY, SPREADS } from '../src/scheme.js';
import { fieldOf } from '../src/fields.js';
import { slotKey } from '../src/editor.js';
import { surfaceOf } from '../src/looks.js';
import { ALL_SLOTS } from '../src/selection.js';
import { el, section } from './dom.js';
import { looks } from './looks.js';

const o = {   // kept between selections
  field: 'colorScheme', type: 'gradient', from: '#FF3634', to: '#10A4E5', long: false, base: '#FF6C02', harmony: 0, palette: 0,
  blend: true, spread: 0, reverse: false, onRoto: false,
};
let shownFor = null;   // the selection "Show on Roto" was ticked for

/** What a redraw depends on. Not the colour inputs: their own dialog would close under the hand. */
export const schemeSig = () => [looks.version, o.field, o.type, o.long, o.harmony, o.palette, o.blend, o.spread, o.reverse, o.onRoto];

/** The box is gone: coming back to the same selection, nothing shows on Roto unasked either. */
export const leaveScheme = () => { o.onRoto = false; };

/** items: the controls selected and in use; at: says which selection this is. onScheme(list or null): what Roto shows meanwhile. */
export function schemeBox(doc, items, at, editable, { onChanges, onScheme, onRedraw }) {
  if (shownFor !== at) o.onRoto = false;   // another selection: nothing shows there unasked
  const fields = ['colorScheme', 'ledOnColor', 'ledOffColor'].filter((k) => items.some(({ control }) => k in control));
  const field = fields.includes(o.field) ? o.field : fields[0];
  const run = () => scheme(items, field, o, looks);
  const map = el('div', { className: 'map' });
  const note = el('div', { className: 'preview' });

  const show = () => {
    const list = run();
    const now = new Map(list.map((s) => [slotKey(s.kind, s.index), s.colour]));
    map.replaceChildren(...ALL_SLOTS.map(({ kind, index }) => {
      const colour = now.get(slotKey(kind, index));
      const dot = el('span', { className: colour === undefined ? 'out' : '' });
      const c = colour ?? doc.setup[kind][index]?.[field];
      if (c !== undefined) dot.style.background = looks.look(surfaceOf(field), c);
      return dot;
    }));
    const different = new Set(list.map((s) => s.colour)).size;
    note.textContent = `${list.length} control${list.length === 1 ? '' : 's'} · ${different} different colour${different === 1 ? '' : 's'}`;
    onScheme(doc, o.onRoto ? list.map((s) => ({ kind: s.kind, index: s.index, key: field, value: s.colour })) : []);
  };
  const row = (text, ...inputs) => el('div', { className: 'field' }, el('label', { textContent: text }), el('span', { className: 'pair' }, ...inputs));
  const pick = (key, value, choices, set = (v) => { o[key] = v; }) => {
    const s = el('select', {}, ...choices.map(([v, t]) => el('option', { value: String(v), textContent: t, selected: v === value })));
    s.dataset.key = `scheme-${key}`;
    s.onchange = () => {
      set(choices[s.selectedIndex][0]);
      onRedraw();
    };
    return s;
  };
  const colour = (key, title) => {
    const i = el('input', { type: 'color', value: o[key].toLowerCase(), title });
    i.dataset.key = `scheme-${key}`;
    i.oninput = () => {
      o[key] = i.value.toUpperCase();
      show();
    };
    return i;
  };
  const tick = (key, text, title = '') => {
    const i = el('input', { type: 'checkbox', checked: o[key] });
    i.dataset.key = `scheme-${key}`;
    i.onchange = () => {
      o[key] = i.checked;
      if (key === 'onRoto') shownFor = at;
      onRedraw();
    };
    return el('label', { className: 'check', title }, i, text);
  };
  const numbered = (list) => list.map(([text], i) => [i, text]);
  const fill = row('Fill', pick('blend', o.blend, [[true, 'Blend through them'], [false, 'Repeat the colours']]));

  const rows = [];
  if (fields.length > 1) rows.push(row('On', pick('field', field, fields.map((k) => [k, fieldOf('buttons', k).label]))));
  rows.push(row('Scheme', pick('type', o.type, [['gradient', 'Gradient'], ['harmony', 'Harmony'], ['palette', 'Palette']])));
  if (o.type === 'gradient') {
    rows.push(row('From, to', colour('from', 'From'), colour('to', 'To')), row('Hue', pick('long', o.long, [[false, 'The short way'], [true, 'The long way round']])));
  } else if (o.type === 'harmony') {
    rows.push(row('Base', colour('base', 'Base')), row('Harmony', pick('harmony', o.harmony, numbered(HARMONIES))), fill);
  } else {
    rows.push(row('Palette', pick('palette', o.palette, numbered(LIBRARY), (v) => { o.palette = v; o.blend = LIBRARY[v][1]; })), fill);
  }
  rows.push(row('Spread', pick('spread', o.spread, numbered(SPREADS))), tick('reverse', 'Reverse'),
    tick('onRoto', 'Show on Roto', 'The page Roto shows takes these colours while you choose, then goes back unless you press Apply'));
  show();
  return section('scheme', 'Colour scheme', ...rows, map, note,
    el('button', { className: 'primary', textContent: 'Apply', disabled: !editable, onclick: () => onChanges(doc, run(), 'colour scheme') }));
}
