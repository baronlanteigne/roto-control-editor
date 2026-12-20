// The panel with several controls selected: the fields they share, and Distribute.

import { usedIn, sharedFields, setShared, clearSlots, fillUnused } from '../src/bulk.js';
import { WHAT, choices, distribute } from '../src/distribute.js';
import { PAGE_SIZE } from '../src/model.js';
import { el, patch, section } from './dom.js';
import { field, number } from './inputs.js';
import { closePicker } from './picker.js';
import { schemeBox, schemeSig } from './scheme-box.js';

const options = { what: 'cc', start: 1, step: 1, order: 'rows', skipUsed: true };   // kept between selections
const ORDERS = [['rows', 'Rows: knobs, then buttons, page by page'], ['kinds', 'All knobs, then all buttons'], ['columns', 'Columns, down the pages']];
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** onChanges(doc, changes, label): the edit, for the doc this was built for. */
export function renderSeveral(root, editor, doc, selection, actions) {
  const { onChanges, onOnly, onRedraw, onHover } = actions;
  const slots = [...selection.slots];
  const items = doc?.setup ? usedIn(doc.setup, slots) : [];
  const editable = editor.canEdit(doc);
  const held = editor.heldBack(doc, items).length;
  const at = slots.map((s) => `${s.kind[0]}${s.index}`).join();
  // the whole setup: Distribute looks at the controls left out too
  patch(root, JSON.stringify([doc?.id, doc?.state, at, doc?.setup?.knobs, doc?.setup?.buttons, editable, held, editor.refusals, options.what, options.order, options.skipUsed, schemeSig()]), () => {
    closePicker();
    if (!doc?.setup) return [el('p', { className: 'muted', textContent: 'Open a setup to edit its controls.' })];
    const kinds = new Set(slots.map((s) => s.kind));
    const unused = slots.length - items.length;
    const out = [el('h3', { textContent: `${items.length} selected${unused ? ` · ${unused} unused` : ''}` })];
    if (held) out.push(el('p', { className: 'warn', textContent: `${held} of these ${held === 1 ? 'has' : 'have'} steps. Leave ${held === 1 ? 'it' : 'them'} out (Ctrl+click): an edit that changes ${held === 1 ? 'it' : 'one'} is refused whole. See Step-name guard, in the top bar.` }));
    if (kinds.size > 1) {
      out.push(el('div', { className: 'pair narrow' },
        el('button', { textContent: 'Knobs only', onclick: () => onOnly('knobs') }), el('button', { textContent: 'Buttons only', onclick: () => onOnly('buttons') })));
    }
    if (unused) {
      out.push(el('button', {
        className: 'fill', textContent: `Add ${unused} unused`, title: 'A new control in each unused slot selected', disabled: !editable,
        onclick: () => onChanges(doc, fillUnused(doc.setup, slots), 'add controls'),
      }));
    }
    if (!items.length) return out;
    const set = (key, v) => onChanges(doc, setShared(usedIn(doc.setup, slots), key, v), key);   // as they are now, not as last drawn
    for (const f of sharedFields(items)) out.push(field(f.field, f.like, f.value, f.range, set, editable, (key, v) => onHover(doc, slots, key, v)));
    out.push(el('button', {
      className: 'clear', textContent: `Clear ${plural(items.length, 'control')}`, title: 'Del', disabled: !editable,
      onclick: () => onChanges(doc, clearSlots(doc.setup, slots), 'clear'),
    }));
    if (items.length > 1) out.push(distributeBox(doc, slots, items, unused, editable, onChanges, onRedraw), schemeBox(doc, items, `${doc.id}/${at}`, editable, actions));
    return out;
  }, `${doc?.id}/${at}`);
}

function distributeBox(doc, slots, items, unused, editable, onChanges, onRedraw) {
  const offered = choices(items);
  const what = offered.includes(options.what) ? options.what : offered[0];
  const { label, min, max } = WHAT[what];
  const within = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));
  const run = () => distribute(doc.setup, slots, { ...options, what, start: within(options.start, [min, max]) });
  const preview = el('div', { className: 'preview' });
  const go = el('button', { className: 'primary', textContent: 'Distribute', onclick: () => onChanges(doc, run().changes, 'distribute') });
  const show = () => {
    const r = run();
    go.disabled = !editable || !r.changes.length;
    preview.replaceChildren(...describe(r, what, label, unused));
  };
  const pick = (key, choicesOf) => {
    const s = el('select', {}, ...choicesOf.map(([v, t]) => el('option', { value: v, textContent: t, selected: v === (key === 'what' ? what : options[key]) })));
    s.dataset.key = `dist-${key}`;
    s.onchange = () => {
      options[key] = s.value;
      onRedraw();
    };
    return s;
  };
  const num = (key, range) => {
    const n = number(`dist-${key}`, `dist-${key}`, within(options[key], range), range, () => {});
    n.onchange = () => { n.value = n.defaultValue = String(within(options[key], range)); };   // what is used, if something else was typed
    n.oninput = () => {   // the preview follows the typing; the panel isn't rebuilt
      const v = Math.round(Number(n.value));
      if (n.value.trim() === '' || !Number.isFinite(v)) return;
      options[key] = within(v, range);
      n.defaultValue = n.value;
      show();
    };
    return n;
  };
  const skip = el('input', { type: 'checkbox', checked: options.skipUsed });
  skip.dataset.key = 'dist-skip';
  skip.onchange = () => {
    options.skipUsed = skip.checked;
    onRedraw();
  };
  const row = (text, input) => el('div', { className: 'field' }, el('label', { textContent: text }), input);
  show();
  return section('distribute', 'Distribute',
    row('What', pick('what', offered.map((w) => [w, WHAT[w].label]))), row('Start', num('start', [min, max])), row('Step', num('step', [1, 64])),
    row('Order', pick('order', ORDERS)),
    ...(what === 'controlChannel' ? [] : [el('label', { className: 'check', title: 'Skip numbers that controls left out of the selection have on the same channel' }, skip, 'Skip numbers in use')]),
    preview, go);
}

/** The preview: what each channel gets, then what to watch out for. */
function describe(r, what, label, unused) {
  const byChannel = new Map();
  for (const { channel, n } of r.given) byChannel.set(channel, [...(byChannel.get(channel) ?? []), n]);
  const lines = [...byChannel].map(([ch, ns]) => `${ch === 'all' ? '' : `ch ${ch} · `}${label} ${ns[0]}${ns.length > 1 ? ` … ${ns.at(-1)}` : ''} (${ns.length})`);
  const warn = [];
  if (r.ranOut.length) {
    const [{ kind, index }] = r.ranOut;
    warn.push(`Ran out at ${kind === 'knobs' ? 'knob' : 'button'} ${index % PAGE_SIZE + 1}, page ${Math.floor(index / PAGE_SIZE) + 1}: ${r.ranOut.length} stay as they are.`);
  }
  if (unused) warn.push(`${unused} unused: left out. Add them above first to include them.`);
  if (r.other) warn.push(`${r.other} send something else: left alone.`);
  if (r.shared) warn.push(`${plural(r.shared, 'number')} also used by other controls on the same channel.`);
  if (r.reserved.length) warn.push(`CC ${r.reserved.join(', ')}: these have a meaning of their own in MIDI.`);
  return [...lines.map((t) => el('div', { textContent: t })), ...warn.map((t) => el('div', { className: 'warn', textContent: t }))];
}
