// One input per field type, for one control or several. A value of undefined = the controls differ: shown as mixed, and
// left alone until something is put there.

import { labelOf } from '../src/fields.js';
import { surfaceOf } from '../src/looks.js';
import { el } from './dom.js';
import { looks } from './looks.js';
import { openPicker } from './picker.js';

const MIXED = '— mixed —';

/**
 * f's row: label, input, hint. c: a control to ask the field about; v: the value; range: [min, max]; set(key, value).
 * hover(key, value or null): a colour looked at in the picker, not picked.
 */
export function field(f, c, v, range, set, editable, hover) {
  const id = `field-${f.key}`;
  const input = control(f, c, v, range, id, (x) => set(f.key, x), (x) => hover(f.key, x));
  for (const e of [input, ...input.querySelectorAll('input, select, button')]) if ('disabled' in e) e.disabled = !editable;
  const hint = v === undefined ? '' : f.hint?.(c);
  return el('div', { className: f.type === 'names' ? 'field wide' : 'field' },
    el('label', { htmlFor: id, textContent: labelOf(f, c) }), input, ...(hint ? [el('div', { className: 'hint', textContent: hint })] : []));
}

function control(f, c, v, range, id, commit, hover) {
  switch (f.type) {
    case 'name': return text(id, f.key, v, commit);
    case 'int': return number(id, f.key, v, range, commit);
    case 'menu': return menu(id, f, v, commit);
    case 'indent':
    case 'bank': return optional(id, f, v, range, commit);
    case 'colour': return swatch(id, f.key, v, commit, hover);
    case 'names': return stepNames(id, c, commit);
    default: throw new TypeError(`no input for field type "${f.type}"`);
  }
}

function text(id, key, value, commit) {
  const i = el('input', { id, type: 'text', defaultValue: value ?? '', placeholder: value === undefined ? MIXED : '', spellcheck: false });
  i.dataset.key = key;
  i.onchange = () => {
    if (value !== undefined || i.value !== '') commit(i.value);   // emptied again: still mixed
    i.value = i.defaultValue = value ?? '';   // an edit redraws with the new value; one that changed nothing (cut to it) shows it again
  };
  i.onkeydown = (e) => {
    if (e.key !== 'Escape') return;
    i.value = i.defaultValue;
    i.blur();
  };
  return i;
}

export function number(id, key, value, [min, max], commit) {
  const shown = value === undefined ? '' : String(value);
  const i = el('input', { id, type: 'number', min, max, step: 1, defaultValue: shown, placeholder: value === undefined ? 'mixed' : '' });
  i.dataset.key = key;
  i.onchange = () => {
    const n = Number(i.value);
    if (i.value.trim() === '' || !Number.isFinite(n)) {
      i.value = i.defaultValue;
      return;
    }
    commit(n);
    i.value = i.defaultValue = shown;   // an edit redraws with the new value; one that changed nothing (clamped to it) shows it again
  };
  return i;
}

function menu(id, f, value, commit) {
  const s = el('select', { id }, ...(value === undefined ? [el('option', { value: '', textContent: MIXED, selected: true, disabled: true })] : []),
    ...f.options.map(([v, label]) => el('option', { value: String(v), textContent: label, selected: v === value })));
  s.dataset.key = f.key;
  s.onchange = () => commit(Number(s.value));
  return s;
}

/** A value that can be off (indent, bank): a checkbox, and the number while it's on. Mixed: the checkbox alone, half ticked. */
function optional(id, f, value, range, commit) {
  const mixed = value === undefined;
  const on = !mixed && value !== f.off;
  const box = el('input', { type: 'checkbox', checked: on, indeterminate: mixed, title: mixed ? 'Mixed' : on ? 'On' : 'Off' });
  box.dataset.key = `${f.key}-on`;
  box.onchange = () => commit(box.checked ? f.onValue : f.off);
  const n = number(id, f.key, on ? value : f.onValue, range, commit);
  n.hidden = !on;
  return el('span', { className: 'pair' }, box, n);
}

function swatch(id, key, value, commit, hover) {
  const mixed = value === undefined;
  const surface = surfaceOf(key);
  const b = el('button', { id, type: 'button', className: mixed ? 'swatch mixed' : 'swatch', title: mixed ? 'Mixed colours' : `Colour ${value}` });
  b.dataset.key = key;
  if (!mixed) b.style.background = looks.look(surface, value) ?? 'transparent';
  b.onclick = () => openPicker(b, value, surface, commit, hover);
  return el('span', { className: 'pair' }, b, el('span', { className: 'muted', textContent: mixed ? 'mixed' : String(value) }));
}

function stepNames(id, c, commit) {
  const list = el('div', { className: 'names', id });
  for (let i = 0; i < c.hapticSteps; i++) {
    const t = text(`${id}-${i}`, `step-${i}`, c.stepNames[i], (x) => commit(c.stepNames.map((n, j) => (j === i ? x : n))));
    t.placeholder = `step ${i + 1}`;
    list.append(t);
  }
  return list;
}
