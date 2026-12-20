// The setups list, the setup's header and the 4-page grid, drawn from the editor's state.

import { SETUP_COUNT, CONTROL_COUNT, PAGE_SIZE, KNOB_TYPE, BUTTON_TYPE, NO_INDENT } from '../src/model.js';
import { summary } from '../src/fields.js';
import { slotKey } from '../src/editor.js';
import { channelsOf } from '../src/bulk.js';
import { sameSlot } from '../src/selection.js';
import { el, patch } from './dom.js';
import { looks } from './looks.js';

const pad2 = (n) => String(n).padStart(2, '0');

/** The files (• = not saved), then Roto's 64 setups (● = the one Roto shows; data-si: a file can be dropped on them). */
export function renderSetups(nav, editor, { onOpen, onClose }) {
  const rows = [];
  const files = [...editor.docs.values()].filter((d) => d.source === 'file');
  if (files.length) {
    rows.push(el('h3', { textContent: 'Files' }));
    for (const d of files) {
      rows.push(el('div', { className: 'file' },
        row(editor, d.id, pad2(d.si + 1), `${d.setup.name}${d.edited ? ' •' : ''}`, false, onOpen, `${d.fileName}${d.edited ? ' · not saved' : ''}`),
        el('button', { className: 'close', textContent: '×', title: 'Close', ariaLabel: `Close ${d.fileName}`, onclick: () => onClose(d) })));
    }
  }
  if (editor.link) {
    rows.push(el('h3', { textContent: 'Roto' }));
    if (!editor.names.length) rows.push(el('p', { className: 'muted note', textContent: 'reading names…' }));
    editor.names.forEach((name, si) => {
      const r = row(editor, `roto:${si}`, pad2(si + 1), name, editor.rotoSetup === si, onOpen);
      r.dataset.si = si;
      rows.push(r);
    });
  }
  if (!rows.length) rows.push(el('p', { className: 'muted note', textContent: 'Connect a ROTO-CONTROL, try the Demo, or open a setup file.' }));
  nav.replaceChildren(...rows);
}

function row(editor, id, num, name, here, onOpen, title = '') {
  const b = el('button', { className: 'row', title, onclick: () => onOpen(id) },
    el('span', { className: 'num', textContent: num }), el('span', { className: 'label', textContent: name }));
  b.classList.toggle('open', editor.openId === id);
  b.classList.toggle('here', here);
  return b;
}

/** Where the setup is from, its name (rename here), its MIDI channel, Show on Roto, and what isn't on Roto yet. */
export function renderHead(head, editor, doc, actions) {
  const unsent = doc ? editor.unsent(doc) : null;
  const count = unsent ? unsent.changes.length + (unsent.name === undefined ? 0 : 1) : 0;
  const channels = doc?.setup ? channelsOf(doc.setup) : [];
  const sig = JSON.stringify(doc && [
    channels, doc.progress,
    doc.id, doc.state, doc.setup?.name, doc.error?.message, editor.canEdit(doc), !!editor.link, editor.rotoSetup === doc.si,
    count, !!doc.writing, doc.problems.get('name'), editor.link && doc.setup ? editor.names : null,
  ]);
  patch(head, sig, () => {
    if (!doc) return [];
    const where = doc.source === 'roto' ? `Setup ${doc.si + 1}` : doc.fileName;
    const name = el('input', {
      type: 'text', className: 'name', defaultValue: doc.setup?.name ?? editor.names[doc.si] ?? '', disabled: !editor.canEdit(doc),
      title: 'Setup name: up to 12 bytes', spellcheck: false,
    });
    name.dataset.key = 'setup-name';
    name.onchange = () => {
      actions.onRename(doc, name.value);   // this doc, whatever is open by then
      name.value = name.defaultValue = doc.setup?.name ?? '';   // as it is now: also when the cut name is the one it had
    };
    name.onkeydown = (e) => {
      if (e.key === 'Enter') name.blur();
      if (e.key === 'Escape') {
        name.value = name.defaultValue;
        name.blur();
      }
    };
    const parts = [el('span', { className: 'muted', textContent: where }), name];
    if (doc.state === 'reading') parts.push(el('span', { className: 'muted', textContent: 'reading…' }));
    if (doc.state === 'failed') {
      parts.push(el('span', { className: 'bad', textContent: `Couldn't read it: ${doc.error.message}` }),
        el('button', { textContent: 'Try again', onclick: () => actions.onOpen(doc.id) }));
    }
    if (channels.length) parts.push(channelInput(doc, channels, editor.canEdit(doc), actions));
    if (doc.problems.has('name')) parts.push(el('span', { className: 'bad', textContent: doc.problems.get('name') }));
    if (doc.source === 'roto' && editor.link && doc.state === 'ready') {
      const here = editor.rotoSetup === doc.si;
      parts.push(el('button', { textContent: here ? 'On Roto' : 'Show on Roto', disabled: here, title: 'Roto switches to this setup', onclick: actions.onShow }));
      if (doc.writing) parts.push(el('span', { className: 'muted', textContent: doc.progress?.total > 1 ? `writing ${doc.progress.done} / ${doc.progress.total}…` : 'writing…' }));
      else if (count) parts.push(el('span', { className: 'warn', textContent: `${count} not on Roto` }), el('button', { textContent: 'Send', onclick: actions.onSend }));
    }
    if (editor.link && doc.state === 'ready' && editor.names.length) parts.push(writeTo(doc, editor.names, actions));
    return parts;
  }, doc?.id);
}

/** Puts this setup, as it is here, on a setup of Roto (asked first). */
function writeTo(doc, names, { onWriteTo }) {
  const s = el('select', { className: 'write-to', title: 'Replaces a setup on Roto with this one' }, el('option', { value: '', textContent: 'Write to setup…' }),
    ...Array.from({ length: SETUP_COUNT }, (_, si) => el('option', { value: String(si), textContent: `${pad2(si + 1)} ${names[si]}`, disabled: doc.id === `roto:${si}` })));
  s.onchange = () => {
    const si = Number(s.value);
    s.value = '';
    onWriteTo(doc, si);
  };
  return s;
}

/** The setup's channel: the one all its controls share, or mixed. A channel typed here goes to every control. */
function channelInput(doc, channels, editable, { onChannel }) {
  const one = channels.length === 1 ? String(channels[0]) : '';
  const i = el('input', { type: 'number', min: 1, max: 16, defaultValue: one, placeholder: channels.join(', '), disabled: !editable });
  i.dataset.key = 'setup-channel';
  i.onchange = () => {
    const n = Math.round(Number(i.value));
    const ok = i.value.trim() !== '' && n >= 1 && n <= 16;
    i.value = i.defaultValue = one;   // an edit redraws with the new one
    if (ok) onChannel(doc, n);
  };
  return el('label', { className: 'check', title: one ? 'MIDI channel of every control' : `Controls on channels ${channels.join(', ')}. A channel typed here goes to every control.` }, one ? 'Ch' : 'Ch (mixed)', i);
}

const KINDS = ['knobs', 'buttons'];

/** 4 pages; each: its label (click = Roto shows that page), 8 knobs, then their 8 buttons. */
export function renderGrid(grid, editor, doc, selection, { onSelect, onShowPage }) {
  if (!doc?.setup) {
    grid.replaceChildren();
    return;
  }
  const unsent = new Set(editor.unsent(doc).changes.map((c) => slotKey(c.kind, c.index)));
  const onRoto = doc.source === 'roto' && !!editor.link && editor.rotoSetup === doc.si;
  const mainChannel = channelsOf(doc.setup)[0];
  const pages = [];
  for (let p = 0; p < CONTROL_COUNT / PAGE_SIZE; p++) {
    const here = onRoto && editor.rotoPage === p;
    const label = el('button', {
      className: 'label', textContent: `P${p + 1}`, disabled: !onRoto,
      title: here ? 'Roto shows this page' : onRoto ? 'Show this page on Roto' : '', onclick: () => onShowPage(p),
    });
    const page = el('div', { className: here ? 'page here' : 'page' }, label);
    for (const kind of KINDS) {
      for (let i = p * PAGE_SIZE; i < (p + 1) * PAGE_SIZE; i++) page.append(cell(doc, kind, i, selection, unsent, mainChannel, onSelect));
    }
    pages.push(page);
  }
  grid.replaceChildren(...pages);
}

function cell(doc, kind, index, selection, unsent, mainChannel, onSelect) {
  const c = doc.setup[kind][index];
  const key = slotKey(kind, index);
  const div = el('div', { className: `cell ${kind === 'knobs' ? 'knob' : 'button'}`, title: doc.problems.get(key) ?? '', onclick: (e) => onSelect({ kind, index }, { shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }) });
  div.classList.toggle('selected', selection.has({ kind, index }));
  div.classList.toggle('lead', selection.size > 1 && sameSlot(selection.lead, { kind, index }));
  div.classList.toggle('problem', doc.problems.has(key));
  div.classList.toggle('unsent', unsent.has(key));
  if (!c) {
    div.classList.add('unused');
    div.append(el('div', { className: 'name', textContent: '—' }),
      el('div', { className: 'sum', textContent: `${kind === 'knobs' ? 'knob' : 'button'} ${index % PAGE_SIZE + 1}` }));
    return div;
  }
  div.style.setProperty('--swatch', looks.look('screen', c.colorScheme) ?? 'transparent');
  if (kind === 'buttons') div.style.setProperty('--led', looks.look('led', c.ledOnColor) ?? 'transparent');
  div.append(el('div', { className: 'name', textContent: c.controlName || '(no name)' }), el('div', { className: c.controlChannel === mainChannel ? 'sum' : 'sum off-channel', textContent: summary(kind, c) }));
  const tags = kind === 'knobs' ? knobTags(c) : buttonTags(c);
  if (tags) div.append(el('div', { className: 'tags', textContent: tags }));
  return div;
}

function knobTags(c) {
  if (c.hapticMode === KNOB_TYPE.STEP) return `${c.hapticSteps} steps`;
  if (c.hapticMode === KNOB_TYPE.CENTRE_INDENT) return 'centre indent';
  return c.hapticIndent1 !== NO_INDENT || c.hapticIndent2 !== NO_INDENT ? 'indents' : '';
}

const buttonTags = (c) => (c.hapticMode === BUTTON_TYPE.TOGGLE ? `toggle${c.hapticSteps ? ` · ${c.hapticSteps} steps` : ''}` : '');
