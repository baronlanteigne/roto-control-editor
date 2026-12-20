// Roto-Control Editor: wires the page to the editor and to Roto (Web Serial, or the Demo).

import { connectRoto, isRotoPort, ROTO_FILTER } from '../src/webserial.js';
import { RotoLink } from '../src/link.js';
import { FakeRoto } from '../src/demo.js';
import { demoSetups } from '../src/demo-setups.js';
import { readInfo, readSetupNames } from '../src/device.js';
import { Editor, StepsGuarded } from '../src/editor.js';
import { parseSetupFile, setupToFile, fileNameFor, exportName, exportFiles } from '../src/files.js';
import { zip } from '../src/zip.js';
import { Drafts } from '../src/drafts.js';
import { SETUP_COUNT, PAGE_SIZE, pageOf } from '../src/model.js';
import { setField } from '../src/fields.js';
import { Selection, ALL_SLOTS } from '../src/selection.js';
import { usedIn, setShared, clearSlots, copySlots, paste } from '../src/bulk.js';
import { TouchPicker } from '../src/midi.js';
import { el, selectOnClick } from './dom.js';
import { renderSetups, renderHead, renderGrid } from './grid.js';
import { renderPanel } from './panel.js';
import { renderSeveral } from './several.js';
import { RotoMidi } from './roto-midi.js';
import { closePicker } from './picker.js';
import { leaveScheme } from './scheme-box.js';
import { MatchView } from './match.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODES = ['MIDI', 'PLUGIN', 'MIX', 'RAW CONTROL'];
const editor = new Editor({ onChange: () => { draw(); keepFiles(); }, onError: (e) => say(e.message, true) });
let connection = null;     // { label, link, transport?, demo? }: closed before the next Connect or Demo
let chooseNext = false;    // after a failed Connect, let the person pick another port
let busy = false;
const selection = new Selection();
let clip = null;           // what Ctrl+C took (copySlots): pastes into any setup

function say(text, bad = false) {
  const s = $('status');
  s.textContent = text;
  s.title = text;
  s.classList.toggle('bad', bad);
}

/** One connect / demo / show at a time: clicks meanwhile are ignored. */
const oneAtATime = (fn) => async (...args) => {
  if (busy) return;
  busy = true;
  draw();
  try {
    await fn(...args);
  } catch (e) {
    say(e.message, true);
  } finally {
    busy = false;
    draw();
  }
};

async function start(link, label, extra = {}) {
  connection = { label, link, ...extra };
  try {
    const info = await readInfo(link);
    connection.label = `${label} · v${info.firmware.version}`;
    editor.attach(link, info);   // from here on, a SEL on Roto is followed
    say(`${connection.label} · reading names…`);
    editor.setNames(await readSetupNames(link));
    say(`${connection.label} · 64 setups`);
    await editor.openRoto(editor.rotoSetup);
  } catch (e) {
    await disconnect();
    throw e;
  }
}

/**
 * No new edits; writes running (with edits made before) finish first: a port closed mid-write leaves Roto in a config
 * session. A whole setup can take a minute (a stepped control: 0.6–0.9 s); a request that fails ends the write. The cap
 * is only a safety net.
 */
async function disconnect() {
  const old = connection;
  connection = null;
  editor.beginClose();
  if ([...editor.docs.values()].some((d) => d.writing)) say('Finishing writes…');
  await Promise.race([editor.settled(), sleep(90000)]);
  const rescued = editor.detach();
  await old?.transport?.close();
  return rescued;
}

/** What to add to a message once Roto is gone: the setups it doesn't hold as they are here. */
function rescuedNote(rescued) {
  if (!rescued.length) return '';
  const which = rescued.map((d) => `setup ${d.si + 1}`).join(', ');
  return ` Not all of ${which} is on Roto: kept under Files, to write back later.`;
}

$('connect').onclick = oneAtATime(async () => {
  const wasSerial = connection && !connection.demo;
  const rescued = await disconnect();
  if (wasSerial) return say(`Disconnected.${rescuedNote(rescued)}`, rescued.length > 0);
  let roto;
  try {
    let ports = chooseNext ? [] : (await navigator.serial.getPorts()).filter(isRotoPort);
    if (!ports.length) ports = [await navigator.serial.requestPort({ filters: [ROTO_FILTER] })];
    roto = await connectRoto(ports, { onMessage: (m) => editor.rotoMessage(m) });
    chooseNext = false;
  } catch (e) {
    chooseNext = true;
    throw e;
  }
  roto.transport.closed.then(({ byUs, error }) => {
    if (byUs || connection?.transport !== roto.transport) return;
    connection = null;
    const rescued = editor.detach();
    say(`Roto went away${error ? ` (${error.message})` : ''}. Connect again once it's back.${rescuedNote(rescued)}`, true);
  });
  await start(roto.link, 'ROTO-CONTROL', { transport: roto.transport });
});

$('demo').onclick = oneAtATime(async () => {
  const wasDemo = connection?.demo;
  const rescued = await disconnect();
  if (wasDemo) return say(`Demo stopped.${rescuedNote(rescued)}`, rescued.length > 0);
  const roto = new FakeRoto({ withSample: true, latencyMs: 2 });
  for (const s of demoSetups()) roto.loadSetup(s);
  roto.current = 1;   // it opens on the fullest one
  window.demoMidi = (...bytes) => onMidi(bytes);   // as if Roto sent it: demoMidi(0xb0, 20, 64)
  window.demoRoto = roto;   // Roto's own buttons, from the console: demoRoto.selectSetup(3), demoRoto.selectPage(1)
  await start(new RotoLink(roto, { onMessage: (m) => editor.rotoMessage(m) }), 'Demo', { demo: true });
});

addEventListener('beforeunload', (e) => {
  editor.endPreview();   // Roto gets its own colours back, if the person stays until that is written
  if ([...editor.docs.values()].some((d) => d.writing)) e.preventDefault();   // a write cut off leaves Roto in a config session
  keepNow();
  if (!kept && files().some((d) => d.edited)) e.preventDefault();
});

// On at every start: turning it off is for this visit only.
$('step-guard').onchange = () => {
  const on = $('step-guard').checked;
  if (!on && !confirm('Turn the step-name guard off?\n\nWriting or clearing a control with steps can change step names in other setups on Roto, and Undo doesn\'t bring those back. Export All first.')) {
    $('step-guard').checked = true;
    return;
  }
  editor.setStepGuard(on);
  say(on ? 'Step-name guard on' : 'Step-name guard off: controls with steps are written to Roto', !on);
};

$('follow').onchange = () => { editor.follow = $('follow').checked; };

/**
 * Roto follows (the top bar): Roto shows setup si, and page if given, when it's on and Roto is connected. Files never
 * move Roto. Latest wins (editor.goTo): arrowing through the grid sends no request per step.
 */
function rotoFollows(si, page) {
  if (!$('roto-follows').checked || !editor.link) return;
  editor.goTo(si, page).catch((e) => say(e.message, true));
}

$('open').onclick = () => $('file').click();
$('file').onchange = async () => {
  await openFiles([...$('file').files]);
  $('file').value = '';
};

/** The setup of Roto under the pointer in the list, or null. */
const dropRow = (e) => (editor.link ? e.target.closest?.('[data-si]') ?? null : null);

function markDrop(row) {
  for (const r of document.querySelectorAll('.setups .drop')) if (r !== row) r.classList.remove('drop');
  row?.classList.add('drop');
}

addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  markDrop(dropRow(e));
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) markDrop(null); });
addEventListener('drop', (e) => {
  markDrop(null);
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault();
  if (matchView.isOpen) return;
  const row = dropRow(e);
  const dropped = [...e.dataTransfer.files];
  if (row && dropped.length === 1) writeFile(dropped[0], Number(row.dataset.si));
  else openFiles(dropped);   // several, on a setup or not: each can be written from there
});

const writeFile = oneAtATime(async (file, si) => {
  let setup;
  try {
    setup = parseSetupFile(await file.text());
  } catch (e) {
    throw new Error(`${file.name}: ${e.message}`);
  }
  await writeTo(setup, si);
});

/** Replaces setup si of Roto with this one: opens it, asks, writes. One undo step. */
async function writeTo(setup, si) {
  const back = editor.openId;
  const doc = await editor.openRoto(si);
  if (doc.state !== 'ready') throw doc.error;
  await sleep(50);   // the page shows what would be replaced before it asks
  const { changes, name } = editor.differences(doc, setup);
  const target = `setup ${si + 1}`;
  if (!changes.length && name === undefined) return say(`"${setup.name}" is on ${target} already`);
  const goBack = () => { if (editor.openId === doc.id && editor.docs.has(back)) editor.openId = back; };
  const held = editor.heldBack(doc, changes);
  if (held.length) {
    goBack();
    throw new StepsGuarded(held);
  }
  const lost = changes.filter(({ kind, index }) => doc.setup[kind][index]).length;
  const what = lost ? `${controls(lost)} there ${lost === 1 ? 'is' : 'are'} changed or cleared.` : 'Nothing there is lost.';
  if (!confirm(`Write "${setup.name}" to ${target} "${doc.setup.name}"? ${what} Undo brings the old setup back.`)) {
    goBack();
    return say('Nothing written');
  }
  editor.replace(doc, setup);
  rotoFollows(si);
  const writing = `Writing "${doc.setup.name}" to ${target}…`;
  say(writing);
  doc.writing?.then(() => {   // not waited for: Undo can interrupt it, and the header shows how far it is
    const none = (d) => !d.changes.length && d.name === undefined;
    if (editor.canEdit(doc) && none(editor.unsent(doc)) && none(editor.differences(doc, setup))) say(`${target[0].toUpperCase()}${target.slice(1)} is written. Undo brings the old one back.`);
    else if ($('status').textContent === writing) say('');   // undone, or edited since
  });
}

async function openFiles(files) {
  const bad = [];
  let opened = 0;
  for (const f of files) {
    try {
      editor.openFile(parseSetupFile(await f.text()), f.name);
      opened++;
    } catch (e) {
      bad.push(`${f.name}: ${e.message}`);
    }
  }
  if (bad.length) say(bad.join(' · '), true);
  else say(`Opened ${opened} file${opened === 1 ? '' : 's'}`);
}

$('save').onclick = () => {
  const doc = editor.open;
  if (!doc?.setup) return;
  const name = (doc.source === 'file' && doc.fileName) || fileNameFor(doc.setup);   // a file keeps its own name
  download(name, setupToFile(doc.setup), 'application/json');
  if (doc.source === 'file') editor.fileSaved(doc);
  say(`Saved ${name}`);
};

function download(name, content, type) {
  const a = el('a', { href: URL.createObjectURL(new Blob([content], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

$('export').onclick = oneAtATime(async () => {
  const setups = await editor.readAll((n) => say(`Reading setup ${n + 1} of ${SETUP_COUNT}…`));
  const now = new Date();
  const folder = exportName(now);
  const list = exportFiles(setups, folder);
  if (!list.length) return say('Every setup on Roto is empty: nothing to export');
  download(`${folder}.zip`, zip(list, now), 'application/zip');
  say(`Saved ${folder}.zip: ${list.length} setup${list.length === 1 ? '' : 's'} in use`);
});

// The setups under Files are kept in this browser until they're closed (src/drafts.js).
const drafts = new Drafts(() => localStorage);
const files = () => [...editor.docs.values()].filter((d) => d.source === 'file');
let kept = true;        // the browser keeps them all
let keepTimer = null;

/** Soon, not at once: a bulk edit or a drag of a colour changes a file many times. */
function keepFiles() {
  keepTimer ??= setTimeout(keepNow, 300);
}

function keepNow() {
  clearTimeout(keepTimer);
  keepTimer = null;
  const before = kept;
  kept = drafts.sync(files());
  if (before && !kept) say('This browser can\'t keep your files: save them before you leave', true);
}

addEventListener('pagehide', () => {   // an edit that never reached Roto comes back under Files
  clearTimeout(keepTimer);
  drafts.sync(editor.asDrafts());
});

function restoreFiles() {
  const found = drafts.load();
  for (const draft of found) drafts.adopt(editor.openFile(draft.setup, draft.fileName, draft), draft);
  if (found.length) say(`${found.length} file${found.length === 1 ? '' : 's'} from last time`);
}

$('undo').onclick = () => editor.undo();
$('redo').onclick = () => editor.redo();

selectOnClick();

addEventListener('keydown', (e) => {
  if (matchView.isOpen) return;
  const typing = e.target.closest?.('input, select, textarea');
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && !typing && (key === 'z' || key === 'y')) {
    e.preventDefault();
    if (key === 'y' || e.shiftKey) editor.redo();
    else editor.undo();
    return;
  }
  if (mod && !typing && !e.altKey && !document.querySelector('.picker')) {
    const act = { a: selectAll, c: copy, x: cut, v: pasteHere }[key];
    if (!act || (key === 'c' && !getSelection().isCollapsed)) return;   // text picked on the page: the browser copies it
    e.preventDefault();
    act();
    return;
  }
  if (typing || mod || e.altKey || document.querySelector('.picker')) return;
  if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    selection.move(e.key, { shift: e.shiftKey });
    selectionMoved();
  } else if (e.key === 'Escape') {
    selection.one();
    draw();
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && (e.target === document.body || $('grid').contains(e.target))) {
    // not with focus on a button elsewhere (a setup in the list, the colour swatch): Backspace there isn't meant for the grid
    const doc = editor.open;
    if (doc?.setup) change(doc, clearSlots(doc.setup, selection.slots), 'clear');
  }
});

/** One undo step, for a doc that can still be edited. */
function change(doc, changes, label) {
  return changes.length > 0 && editor.canEdit(doc) && editor.edit(doc, changes, label);
}

const controls = (n) => `${n} control${n === 1 ? '' : 's'}`;

function selectAll() {
  selection.all();
  draw();
}

/** False if there is nothing to copy. */
function copy() {
  const doc = editor.open;
  const taken = doc?.setup && copySlots(doc.setup, selection.slots);
  if (!taken) return false;
  clip = taken;
  say(`Copied ${controls(clip.items.length)}`);
  return true;
}

function cut() {
  const doc = editor.open;
  if (editor.canEdit(doc) && copy()) change(doc, clearSlots(doc.setup, selection.slots), 'cut');
}

function pasteHere() {
  const doc = editor.open;
  if (!clip || !editor.canEdit(doc)) return;
  const { changes, left } = paste(clip, selection.slots);
  if (!changes.length) return say(`Nothing pasted: a ${clip.items[0].kind === 'knobs' ? 'knob' : 'button'} was copied, select one to paste onto`, true);
  const held = editor.heldBack(doc, changes).length > 0;
  change(doc, changes, 'paste');
  if (held) return;   // the guard said why not
  say(`Pasted ${controls(changes.length)}${left ? `, ${left} didn't fit` : ''}`, left > 0);
}

// Turn to select: Roto's own MIDI output says which control was turned or pressed (Web MIDI).
const picker = new TouchPicker();
const rotoMidi = new RotoMidi({ onMidi, onState: say });

function onMidi(data) {
  const doc = editor.open;
  if (matchView.isOpen || doc?.source !== 'roto' || !editor.link || doc.state !== 'ready' || doc.si !== editor.rotoSetup) return;
  const slots = picker.pick(doc.setup, editor.rotoPage, data, performance.now());
  if (!slots || (slots.length === selection.size && slots.every((s) => selection.has(s)))) return;   // selected already: typing goes on
  if ($('panel').contains(document.activeElement)) document.activeElement.blur();   // what was typed goes to the control it was for
  selection.set(slots);
  draw();   // not rotoFollows: Roto shows it already
}

$('touch').onchange = async () => {
  if (!$('touch').checked) return rotoMidi.stop();
  try {
    await rotoMidi.start();
  } catch (e) {
    $('touch').checked = false;
    say(`Turn to select: ${e.message}`, true);
  }
};

const matchView = new MatchView($('matching'), editor, { say, onClose: () => draw() });
$('match').onclick = () => {
  if (matchView.isOpen) return matchView.close();
  closePicker();
  endScheme();
  editor.endPreview();
  matchView.open();
  draw();
};

let schemeShown = null;   // { doc, list }: the scheme Roto shows while it's being chosen

function endScheme() {
  schemeShown = null;
  leaveScheme();
}

/**
 * Colours looked at, not picked: Roto shows them (Editor.preview). list: [{ kind, index, key, value }]. Only what is on
 * its screens now, and of several, only those without steps: one with steps takes 0.6–0.9 s to write.
 */
function showOnRoto(doc, list) {
  const seen = doc.si === editor.rotoSetup ? list.filter(({ index }) => pageOf(index) === editor.rotoPage) : [];
  const quick = seen.length > 1 ? seen.filter(({ kind, index }) => !doc.setup[kind][index]?.hapticSteps) : seen;
  editor.preview(doc, quick.map(({ kind, index, key, value }) => ({ kind, index, as: (c) => (c && key in c ? setField(kind, c, key, value) : c) })));
}

const actions = {
  onHover(doc, slots, key, value) {
    if (value !== null) showOnRoto(doc, slots.map((s) => ({ ...s, key, value })));
    else if (schemeShown) showOnRoto(schemeShown.doc, schemeShown.list);
    else editor.endPreview();
  },
  onScheme(doc, list) {
    if (!list.length && !schemeShown) return;
    schemeShown = list.length ? { doc, list } : null;
    if (schemeShown) showOnRoto(doc, list);
    else editor.endPreview();
  },
  onOpen(id) {
    if (id.startsWith('roto:')) {
      const si = Number(id.slice(5));
      rotoFollows(si);   // before the read: Roto switches now, not once the setup is read
      editor.openRoto(si);
    } else {
      editor.openId = id;
      draw();
    }
  },
  // doc and slot: what the input was built for, which may not be what's open now. canEdit is false for a doc that
  // isn't open any more (Roto connected again): its edit is dropped.
  onRename(doc, name) {
    if (editor.canEdit(doc)) editor.rename(doc, name);
  },
  onWriteTo: oneAtATime((doc, si) => writeTo(structuredClone(doc.setup), si)),
  onClose(doc) {
    if (doc.edited && !confirm(`Close "${doc.setup.name}"? Its changes aren't saved in a file.`)) return;
    editor.closeFile(doc);
  },
  onShow: oneAtATime(() => editor.show(editor.open.si)),
  onShowPage: oneAtATime((page) => editor.showPage(page)),
  onSend() { editor.sync(editor.open); },
  onSelect(slot, keys) {
    selection.click(slot, keys);
    selectionMoved();
  },
  onOnly(kind) {
    selection.only(kind);
    draw();
  },
  onChanges(doc, changes, label) { change(doc, changes, label); },
  onChannel(doc, channel) { change(doc, setShared(usedIn(doc.setup, ALL_SLOTS), 'controlChannel', channel), 'setup channel'); },
  onRedraw() { draw(); },
  onEdit(doc, { kind, index }, control, label) {
    if (editor.canEdit(doc)) editor.edit(doc, [{ kind, index, control }], label);
  },
};

/** Roto follows to the page of the slot last clicked. */
function selectionMoved() {
  const doc = editor.open;
  if (doc?.source === 'roto') rotoFollows(doc.si, Math.floor(selection.lead.index / PAGE_SIZE));
  draw();
}

let drawPending = false;
/** Redraws once per frame, however many changes came in. */
function draw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    drawNow();
  });
}

function drawNow() {
  const doc = editor.open;
  $('layout').hidden = matchView.isOpen;
  drawBar(doc);
  if (matchView.isOpen) return matchView.update();
  renderSetups($('setups'), editor, actions);
  renderHead($('head'), editor, doc, actions);
  renderGrid($('grid'), editor, doc, selection, actions);
  if (selection.size > 1) renderSeveral($('panel'), editor, doc, selection, actions);
  else renderPanel($('panel'), editor, doc, selection.lead, actions);
  if (schemeShown && !$('panel').querySelector('.scheme')) {   // its box is gone
    endScheme();
    editor.endPreview();
  }
}

function drawBar(doc) {
  $('connect').textContent = connection && !connection.demo ? 'Disconnect' : 'Connect';
  $('demo').textContent = connection?.demo ? 'Stop demo' : 'Demo';
  $('connect').disabled = busy || !('serial' in navigator);
  $('demo').disabled = busy;
  $('device').textContent = connection ? `${connection.label} · ${MODES[editor.rotoMode] ?? `mode ${editor.rotoMode}`}` : 'Not connected';
  const matching = matchView.isOpen;
  $('match').textContent = matching ? 'Back to the setups' : 'Match colours…';
  $('open').disabled = matching;
  $('save').disabled = matching || !doc?.setup;
  $('step-guard').disabled = matching;   // turned on then, it would hold back the spare setup's own controls
  $('match').disabled = editor.exporting;   // nothing is previewed during an export
  $('export').disabled = matching || busy || !editor.link || editor.closing;
  $('undo').disabled = matching || !editor.canUndo;
  $('redo').disabled = matching || !editor.canRedo;
}

restoreFiles();
if (!('serial' in navigator)) say('This browser has no Web Serial: use Chrome or Edge on a computer. Demo and files still work.', true);
// Firefox has it since 151, but how it cuts up what is written isn't known, and Roto can misread a cut request (src/webserial.js).
else if (/Firefox\//.test(navigator.userAgent)) say('Not tried with a ROTO-CONTROL in Firefox: connect in Chrome, Edge or Brave. Demo and files work.', true);
draw();
if (new URLSearchParams(location.search).has('demo')) $('demo').click();   // a link straight into the Demo
