// The panel: every field of the selected control that applies to it.
// Its edits go to the doc and slot it was built for (onEdit(doc, slot, control, label)), whatever is open by then.

import { FIELDS, applies, rangeOf, setField } from '../src/fields.js';
import { PAGE_SIZE } from '../src/model.js';
import { newControl } from '../src/bulk.js';
import { slotKey } from '../src/editor.js';
import { el, patch } from './dom.js';
import { field } from './inputs.js';
import { looks } from './looks.js';
import { closePicker } from './picker.js';

export function renderPanel(root, editor, doc, { kind, index }, { onEdit, onHover }) {
  const c = doc?.setup?.[kind][index] ?? null;
  const guarded = !!c && editor.heldBack(doc, [{ kind, index, control: c }]).length > 0;
  const editable = editor.canEdit(doc) && !guarded;
  const problem = doc?.problems.get(slotKey(kind, index)) ?? null;
  patch(root, JSON.stringify([doc?.id, doc?.state, kind, index, c, editable, guarded, problem, looks.version, editor.refusals]),
    () => build(doc, kind, index, c, editable, guarded, problem, (control, label) => onEdit(doc, { kind, index }, control, label),
      (key, v) => onHover(doc, [{ kind, index }], key, v)),
    `${doc?.id}/${kind}/${index}`);
}

function build(doc, kind, index, c, editable, guarded, problem, onEdit, onHover) {
  closePicker();   // it would commit to the control it was opened for, which this panel no longer shows
  if (!doc?.setup) return [el('p', { className: 'muted', textContent: 'Open a setup to edit its controls.' })];
  const noun = kind === 'knobs' ? 'knob' : 'button';
  const out = [el('h3', { textContent: `${noun} ${index % PAGE_SIZE + 1} · page ${Math.floor(index / PAGE_SIZE) + 1}` })];
  if (problem) out.push(el('p', { className: 'bad', textContent: problem }));
  if (guarded) out.push(el('p', { className: 'warn', textContent: 'Has steps, so it can\'t be edited on Roto: writing it can change step names in other setups. To edit it anyway, turn off Step-name guard in the top bar.' }));
  if (!c) {
    out.push(el('p', { className: 'muted', textContent: 'Unused.' }), el('button', {
      className: 'primary', textContent: `Add ${noun}`, disabled: !editable,
      onclick: () => onEdit(newControl(doc.setup, kind, index), `add ${noun}`),
    }));
    return out;
  }
  const set = (key, v) => onEdit(setField(kind, c, key, v), key);
  for (const f of FIELDS[kind]) if (applies(f, c)) out.push(field(f, c, c[f.key], rangeOf(f, c), set, editable, onHover));
  out.push(el('button', { className: 'clear', textContent: `Clear ${noun}`, title: 'Del', disabled: !editable, onclick: () => onEdit(null, `clear ${noun}`) }));
  return out;
}
