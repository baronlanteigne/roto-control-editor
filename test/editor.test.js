import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Editor, StepsGuarded, sameControl } from '../src/editor.js';
import { RotoLink } from '../src/link.js';
import { FakeRoto } from '../src/demo.js';
import { readInfo, readSetupNames } from '../src/device.js';
import { defaultKnob, defaultButton } from '../src/model.js';
import { sampleSetup } from '../src/sample.js';
import { setField } from '../src/fields.js';
import { pageFromByte } from '../src/protocol.js';

/** The step-name guard is off, unless a test is about it. */
async function live({ stepGuard = false, errors = [], ...options } = {}) {
  const roto = new FakeRoto({ withSample: true, ...options });
  const editor = new Editor({ onError: (e) => errors.push(e), stepGuard });
  const link = new RotoLink(roto, { onMessage: (m) => editor.rotoMessage(m), timeoutMs: 50, quietMs: 20 });
  editor.attach(link, await readInfo(link));
  editor.setNames(await readSetupNames(link));
  const doc = await editor.openRoto(0);
  return { roto, editor, link, doc };
}
const frames = (roto) => roto.log.map((f) => `${f[1]}/${f[2]}`);
const channel = (doc, i, ch) => ({ kind: 'knobs', index: i, control: setField('knobs', doc.setup.knobs[i], 'controlChannel', ch) });
const tick = () => new Promise((r) => setTimeout(r, 5));
const setupsSent = (roto, from = 0) => roto.log.slice(from).filter((f) => f[1] === 2 && f[2] === 3).map((f) => f[5]);   // SET SETUP
const pagesSent = (roto, from = 0) => roto.log.slice(from).filter((f) => f[1] === 1 && f[2] === 3).map((f) => pageFromByte(f[6]));   // SET MODE

test('sameControl ignores key order', () => {
  const k = defaultKnob(0);
  const { controlName, ...rest } = k;
  assert.ok(sameControl(k, { ...rest, controlName }));
  assert.ok(!sameControl(k, { ...k, controlParam: 1 }));
  assert.ok(sameControl(null, null));
  assert.ok(!sameControl(k, null));
});

test('a setup is read once, then comes from the cache', async () => {
  const { roto, editor } = await live();
  const n = roto.log.length;
  await editor.openRoto(0);
  assert.equal(roto.log.length, n);
  assert.equal(editor.open.setup.name, 'demo');
});

test('an edit goes to Roto; undo writes the old control back; redo again', async () => {
  const { roto, editor, doc } = await live();
  const old = doc.setup.knobs[0];
  editor.edit(doc, [channel(doc, 0, 9)]);
  await editor.settled();
  assert.equal(roto.setups[0].knobs[0].controlChannel, 9);
  assert.deepEqual(editor.unsent(doc).changes, []);
  editor.undo();
  await editor.settled();
  assert.ok(sameControl(roto.setups[0].knobs[0], old));
  editor.redo();
  await editor.settled();
  assert.equal(roto.setups[0].knobs[0].controlChannel, 9);
});

test('add a control, clear it, undo the clear', async () => {
  const { roto, editor, doc } = await live();
  editor.edit(doc, [{ kind: 'buttons', index: 9, control: defaultButton(9) }], 'add');
  await editor.settled();
  assert.equal(roto.setups[0].buttons[9].controlName, 'BUTTON 10');
  editor.edit(doc, [{ kind: 'buttons', index: 9, control: null }], 'clear');
  await editor.settled();
  assert.equal(roto.setups[0].buttons[9], null);
  editor.undo();
  await editor.settled();
  assert.equal(roto.setups[0].buttons[9].controlName, 'BUTTON 10');
});

test('rename: Roto and the names list follow (cut to 12 bytes); undo puts it back', async () => {
  const { roto, editor, doc } = await live();
  editor.rename(doc, 'a very long name');
  await editor.settled();
  assert.equal(roto.setups[0].name, 'a very long ');
  assert.equal(editor.names[0], 'a very long ');
  editor.undo();
  await editor.settled();
  assert.equal(roto.setups[0].name, 'demo');
});

test('edits made while a write runs go out in one more write; Roto ends with the last', async () => {
  const { roto, editor, doc } = await live({ latencyMs: 5 });
  const before = roto.log.length;
  for (const ch of [2, 3, 4, 5]) editor.edit(doc, [channel(doc, 0, ch)]);
  await editor.settled();
  assert.equal(roto.setups[0].knobs[0].controlChannel, 5);
  assert.equal(frames(roto).slice(before).filter((f) => f === '1/4').length, 2);
});

test('a control Roto refuses is marked; the others are held', async () => {
  const { editor, doc } = await live({ fault: (key, d) => (key === 0x0207 && d[1] === 1 ? 0x01 : undefined) });
  editor.edit(doc, [channel(doc, 0, 7), channel(doc, 1, 7)]);
  await editor.settled();
  assert.match(doc.problems.get('knobs:1'), /refused/);
  assert.equal(doc.problems.has('knobs:0'), false);
  assert.deepEqual(editor.unsent(doc).changes.map((c) => c.index), [1]);
});

test('a write that times out: the control is marked "not on Roto"; a later sync delivers it', async () => {
  let deaf = true;
  const { roto, editor, doc } = await live({ fault: (key) => (deaf && key === 0x0207 ? 'silent' : undefined) });
  const errors = [];
  editor.onError = (e) => errors.push(e.name);
  editor.edit(doc, [channel(doc, 0, 11)]);
  await editor.settled();
  assert.match(doc.problems.get('knobs:0'), /not on Roto/);
  assert.deepEqual(errors, ['WriteFailed']);
  deaf = false;
  await editor.sync(doc);
  assert.equal(roto.setups[0].knobs[0].controlChannel, 11);
  assert.equal(doc.problems.size, 0);
});

test('a mark goes once the control is back to what Roto holds (undo after a write Roto refused)', async () => {
  const { editor, doc } = await live({ fault: (key) => (key === 0x0207 ? 0x01 : undefined) });
  editor.edit(doc, [channel(doc, 0, 11)]);
  await editor.settled();
  assert.match(doc.problems.get('knobs:0'), /refused/);
  editor.undo();   // nothing to send now
  await editor.settled();
  assert.deepEqual(editor.unsent(doc).changes, []);
  assert.equal(doc.problems.size, 0);
});

test('attach drops a doc: its writes stop, and none goes to the new link', async () => {
  const { roto, editor, doc } = await live();
  const roto2 = new FakeRoto({ withSample: true });
  const link2 = new RotoLink(roto2, { timeoutMs: 50, quietMs: 20 });
  const info = await readInfo(link2);
  const sent = roto2.log.length;
  editor.edit(doc, [channel(doc, 0, 2)]);   // a write starts
  editor.edit(doc, [channel(doc, 0, 3)]);   // and one more is due after it
  const writing = doc.writing;
  editor.attach(link2, info);
  await writing;
  assert.equal(roto2.log.length, sent);
  assert.equal(frames(roto).filter((f) => f === '1/4').length, 1);   // one config session: the one already running
  assert.equal(editor.canEdit(doc), false);
  assert.throws(() => editor.edit(doc, [channel(doc, 0, 4)]), /isn't open/);
});

test('an onChange or onError that throws is logged; writes go on and nothing rejects', async (t) => {
  const { roto, editor, doc } = await live({ fault: (key, d) => (key === 0x0207 && d[1] === 1 ? 'silent' : undefined) });
  const logged = t.mock.method(console, 'error', () => {});
  editor.onChange = () => { throw new Error('ui bug'); };
  editor.onError = () => { throw new Error('worse'); };
  editor.edit(doc, [channel(doc, 0, 9)]);
  await doc.writing;
  assert.equal(roto.setups[0].knobs[0].controlChannel, 9);
  editor.edit(doc, [channel(doc, 1, 9)]);   // this one times out
  await doc.writing;   // and still resolves
  assert.match(doc.problems.get('knobs:1'), /not on Roto/);
  assert.ok(logged.mock.callCount() > 0);
});

test('show on Roto with no Roto: says so', async () => {
  const editor = new Editor();
  await assert.rejects(editor.show(0), /^Error: Roto isn't connected$/);
  await assert.rejects(editor.showPage(1), /^Error: Roto isn't connected$/);
});

test('Roto changes setup or page: the editor follows it, or with follow off only marks it', async () => {
  const { roto, editor } = await live();
  roto.selectPage(2);
  roto.selectSetup(3);
  await tick();
  await editor.settled();
  assert.deepEqual([editor.rotoPage, editor.rotoSetup, editor.open.id], [2, 3, 'roto:3']);
  editor.follow = false;
  roto.selectSetup(5);
  await tick();
  assert.deepEqual([editor.rotoSetup, editor.open.id], [5, 'roto:3']);
});

test('after a setup change the page is read back from Roto, not assumed', async () => {
  const { roto, editor } = await live();
  roto.selectPage(2);
  await tick();
  roto.selectSetup(3);
  roto.page = 0;   // Roto may show another page after SEL
  await tick();
  await editor.settled();
  assert.equal(editor.rotoPage, 0);
  const answer = roto._answer.bind(roto);
  roto._answer = (key, d) => {
    const r = answer(key, d);
    if (key === 0x0203) roto.page = 0;   // the same after SET SETUP from here
    return r;
  };
  await editor.showPage(2);
  await editor.show(4);
  assert.equal(editor.rotoPage, 0);
  roto.log.length = 0;
  await editor.goTo(4, 2);   // so this page select isn't skipped
  assert.deepEqual([roto.page, editor.rotoPage], [2, 2]);
});

test('show on Roto: SET SETUP and SET MODE', async () => {
  const { roto, editor } = await live();
  await editor.show(4);
  await editor.showPage(1);
  assert.deepEqual([roto.current, roto.page, editor.rotoSetup, editor.rotoPage], [4, 1, 4, 1]);
});

test('a file\'s setup is edited here only: undo works, nothing to send', () => {
  const editor = new Editor();
  const doc = editor.openFile(sampleSetup(), 'demo.json');
  editor.edit(doc, [{ kind: 'knobs', index: 0, control: null }]);
  assert.equal(doc.setup.knobs[0], null);
  editor.undo();
  assert.equal(doc.setup.knobs[0].controlName, 'Cutoff');
  assert.deepEqual(editor.unsent(doc), { changes: [], name: undefined });
});

test('an edit that changes nothing isn\'t an undo step', () => {
  const editor = new Editor();
  const doc = editor.openFile(sampleSetup(), 'demo.json');
  assert.equal(editor.edit(doc, [{ kind: 'knobs', index: 0, control: doc.setup.knobs[0] }]), false);
  assert.equal(editor.undoStack.length, 0);
});

test('while Roto is away its setups can\'t be edited, and their undo steps go', async () => {
  const { editor, doc } = await live();
  editor.edit(doc, [channel(doc, 0, 3)]);
  await editor.settled();
  editor.detach();
  assert.equal(editor.canEdit(doc), false);
  assert.throws(() => editor.edit(doc, [channel(doc, 0, 4)]), /isn't connected/);
  assert.equal(editor.canUndo, false);
  assert.equal(editor.undo(), false);
  assert.equal(editor.undoStack.length, 0);
});

test('attach again: Roto\'s setups are read afresh; files and their undo steps stay', async () => {
  const { roto, editor, link, doc } = await live();
  editor.edit(doc, [{ kind: 'knobs', index: 0, control: null }]);
  const file = editor.openFile(sampleSetup(), 'demo.json');
  editor.edit(file, [{ kind: 'knobs', index: 1, control: null }]);
  await editor.settled();
  editor.attach(link, await readInfo(link));
  assert.deepEqual([...editor.docs.keys()], [file.id]);
  assert.deepEqual(editor.undoStack.map((e) => e.id), [file.id]);
  const before = roto.log.length;
  const again = await editor.openRoto(0);
  assert.notEqual(again, doc);
  assert.equal(frames(roto).slice(before).filter((f) => f === '2/5').length, 32);   // every knob read from Roto again
  assert.equal(again.setup.knobs[0], null);   // as Roto holds it now
});

test('Roto follows: quick goTo calls send the first and the last only', async () => {
  const { roto, editor } = await live({ latencyMs: 2 });
  let before = roto.log.length;
  await Promise.all([1, 2, 3, 4].map((si) => editor.goTo(si)));
  assert.deepEqual(setupsSent(roto, before), [1, 4]);
  assert.deepEqual([roto.current, editor.rotoSetup], [4, 4]);
  before = roto.log.length;
  await Promise.all([1, 2, 3].map((page) => editor.goTo(4, page)));
  assert.deepEqual(pagesSent(roto, before), [1, 3]);
  assert.deepEqual(setupsSent(roto, before), []);   // Roto shows setup 5 already
  assert.deepEqual([roto.page, editor.rotoPage], [3, 3]);
  before = roto.log.length;
  await editor.goTo(6, 0);   // another setup and page: the setup first, its page read back (GET MODE), then the page
  assert.deepEqual(frames(roto).slice(before), ['2/3', '1/2', '1/3']);
  assert.deepEqual([roto.current, roto.page], [6, 0]);
});

test('Roto follows: what Roto shows already isn\'t sent, so following a SEL on Roto sends nothing back', async () => {
  const { roto, editor } = await live();
  let before = roto.log.length;
  await editor.goTo(0, 0);
  assert.equal(roto.log.length, before);
  roto.selectSetup(3);   // Follow Roto opens setup 4
  roto.selectPage(2);
  await tick();
  await editor.settled();
  assert.equal(editor.open.id, 'roto:3');
  before = roto.log.length;
  await editor.goTo(3, 2);
  assert.equal(roto.log.length, before);
});

test('Roto follows: an error goes to that goTo; the target waiting still goes; without Roto nothing happens', async () => {
  const { roto, editor } = await live({ fault: (key, d) => (key === 0x0203 && d[0] === 1 ? 0x01 : undefined), latencyMs: 2 });
  const first = editor.goTo(1);
  const second = editor.goTo(2);
  await assert.rejects(first, /refused/);
  assert.equal(await second, undefined);
  assert.deepEqual([roto.current, editor.rotoSetup], [2, 2]);
  editor.detach();
  const before = roto.log.length;
  assert.equal(await editor.goTo(5, 1), undefined);
  assert.equal(roto.log.length, before);
});

test('a SEL on Roto drops the "Roto follows" target waiting, so Roto isn\'t sent back', async () => {
  const { roto, editor } = await live({ latencyMs: (key) => (key === 0x0203 ? 30 : 2) });
  const before = roto.log.length;
  const first = editor.goTo(1);
  const second = editor.goTo(2);   // waits for the first
  await tick();                    // Roto took SET SETUP 1; its answer is on the way
  roto.selectSetup(7);             // a SEL crosses it: the editor asks Roto where it is
  assert.equal(await second, undefined);
  await first;
  await editor.settled();
  assert.deepEqual(setupsSent(roto, before), [1]);
  assert.deepEqual([roto.current, editor.rotoSetup], [7, 7]);
});

test('after a drop, where Roto is is read again: its messages were ignored while the line went quiet', async () => {
  const { roto, editor, doc } = await live({ fault: (key) => (key === 0x0207 ? 'silent' : undefined) });
  editor.edit(doc, [channel(doc, 0, 3)]);   // SET KNOB gets no reply: the link drops
  roto.current = 5;                          // a SEL whose message was lost
  roto.page = 2;
  await editor.settled();
  for (let i = 0; i < 20 && editor.rotoSetup !== 5; i++) await tick();
  assert.deepEqual([editor.rotoSetup, editor.rotoPage], [5, 2]);
  assert.equal(editor.open.id, 'roto:5');   // Follow Roto
});

test('closing: Roto\'s setups can\'t be edited, a write running finishes with what was edited before', async () => {
  const { roto, editor, doc } = await live({ latencyMs: 2 });
  editor.edit(doc, [channel(doc, 0, 3)]);
  editor.edit(doc, [channel(doc, 1, 4)]);   // waits for the first write
  editor.beginClose();
  assert.equal(editor.canEdit(doc), false);
  assert.throws(() => editor.edit(doc, [channel(doc, 2, 5)]), /isn't connected/);
  await editor.settled();
  assert.deepEqual([roto.setups[0].knobs[0].controlChannel, roto.setups[0].knobs[1].controlChannel], [3, 4]);
  assert.equal(await editor.goTo(9), undefined);
  assert.notEqual(roto.current, 9);
});

test('detach drops the undo steps of Roto\'s setups: undo goes on with the files\'', async () => {
  const { editor, doc } = await live();
  const file = editor.openFile(sampleSetup(), 'demo.json');
  editor.edit(file, [{ kind: 'knobs', index: 1, control: null }]);
  editor.edit(doc, [channel(doc, 0, 3)]);
  await editor.settled();
  editor.detach();
  assert.deepEqual(editor.undoStack.map((e) => e.id), [file.id]);
  assert.equal(editor.canUndo, true);
});

const slow = (ms) => (key) => ([0x0207, 0x0208, 0x0209].includes(key) ? ms : 0);
const all = (doc, ch) => doc.setup.knobs.flatMap((c, index) => (c ? [channel(doc, index, ch)] : []));
const sets = (roto, from = 0) => frames(roto).slice(from).filter((f) => f === '2/7').length;

test('a long write goes in batches: a read asked for meanwhile doesn\'t wait for all of it', async () => {
  const { roto, editor, doc } = await live({ latencyMs: slow(10) });
  editor.batchMs = 25;
  const before = roto.log.length;
  editor.edit(doc, all(doc, 9));
  assert.deepEqual([doc.progress.done, doc.progress.total], [0, 7]);
  await editor.openRoto(1);
  assert.ok(doc.writing);   // read while the write goes on
  await editor.settled();
  assert.equal(sets(roto, before), 7);   // each sent once
  assert.ok(frames(roto).slice(before).filter((f) => f === '1/4').length > 1);
  assert.equal(doc.progress, null);
  assert.deepEqual(editor.unsent(doc).changes, []);
});

test('undo during a long write: the rest isn\'t sent, and what was sent is put back', async () => {
  const { roto, editor, doc } = await live({ latencyMs: slow(10) });
  const was = structuredClone(roto.setups[0].knobs);
  const before = roto.log.length;
  editor.edit(doc, all(doc, 9));
  await new Promise((r) => setTimeout(r, 25));
  editor.undo();
  await editor.settled();
  assert.deepEqual(roto.setups[0].knobs, was);
  assert.ok(sets(roto, before) < 12, `${sets(roto, before)} sets`);   // not 7 + 7
});

test('a control Roto refuses isn\'t sent again in each batch', async () => {
  const { roto, editor, doc } = await live({ latencyMs: slow(5), fault: (key, d) => (key === 0x0207 && d[1] === 0 ? 0x01 : undefined) });
  editor.batchMs = 1;   // one control per batch
  const before = roto.log.length;
  editor.edit(doc, all(doc, 9));
  await editor.settled();
  assert.equal(sets(roto, before), 7);
  assert.match(doc.problems.get('knobs:0'), /refused/);
  assert.deepEqual(editor.unsent(doc).changes.map((c) => c.index), [0]);
});

const red = (index) => ({ kind: 'knobs', index, as: (c) => c && setField('knobs', c, 'colorScheme', 71) });
const colour = (roto, i) => roto.setups[0].knobs[i].colorScheme;

test('a preview shows on Roto only: no edit, no undo step; ending it puts Roto back', async () => {
  const { roto, editor, doc } = await live();
  const was = colour(roto, 0);
  editor.preview(doc, [red(0)]);
  await editor.settled();
  assert.deepEqual([colour(roto, 0), doc.setup.knobs[0].colorScheme, editor.canUndo, editor.unsent(doc).changes.length], [71, was, false, 0]);
  editor.endPreview();
  await editor.settled();
  assert.equal(colour(roto, 0), was);
});

test('a new preview replaces the one before, also on another setup; an unused slot is put back unused', async () => {
  const { roto, editor, doc } = await live();
  const other = await editor.openRoto(1);
  const was = colour(roto, 0);
  editor.preview(doc, [red(0)]);
  await editor.settled();
  editor.preview(other, [{ kind: 'knobs', index: 5, as: () => defaultKnob(5) }]);
  await editor.settled();
  assert.deepEqual([colour(roto, 0), roto.setups[1].knobs[5]?.controlName], [was, 'KNOB 6']);
  editor.endPreview();
  await editor.settled();
  assert.equal(roto.setups[1].knobs[5], null);
});

test('picking what is previewed sends nothing more; an edit to something else meanwhile stays', async () => {
  const { roto, editor, doc } = await live();
  editor.preview(doc, [red(0)]);
  await editor.settled();
  editor.edit(doc, [channel(doc, 0, 9)]);
  await editor.settled();
  assert.deepEqual([colour(roto, 0), roto.setups[0].knobs[0].controlChannel], [71, 9]);
  const sent = roto.log.length;
  editor.edit(doc, [{ kind: 'knobs', index: 0, control: setField('knobs', doc.setup.knobs[0], 'colorScheme', 71) }]);
  editor.endPreview();
  await editor.settled();
  assert.deepEqual([roto.log.length, colour(roto, 0), doc.setup.knobs[0].controlChannel], [sent, 71, 9]);
});

test('disconnecting ends a preview first; a file has none', async () => {
  const { roto, editor, doc } = await live();
  const was = colour(roto, 0);
  editor.preview(doc, [red(0)]);
  await editor.settled();
  editor.beginClose();
  await editor.settled();
  editor.detach();
  assert.equal(colour(roto, 0), was);
  const file = editor.openFile(sampleSetup(), 'x.json');
  editor.preview(file, [red(0)]);
  assert.equal(editor.previewing, null);
});

test('a write whose answer never came may be on Roto: what is put back is sent, not taken for there already', async () => {
  const { roto, editor, link, doc } = await live();
  link.slowTimeoutMs = 50;
  const was = colour(roto, 0);
  const slow = (key) => (key === 0x0207 ? 150 : 0);   // Roto takes the SET, but answers after the timeout
  for (const back of ['preview', 'edit', 'rename']) {
    roto.latencyMs = back === 'rename' ? (key) => (key === 0x0204 ? 150 : 0) : slow;
    if (back === 'preview') editor.preview(doc, [red(0)]);
    if (back === 'edit') editor.edit(doc, [{ ...red(0), control: red(0).as(doc.setup.knobs[0]) }]);
    if (back === 'rename') editor.rename(doc, 'other');
    await editor.settled();
    assert.deepEqual([colour(roto, 0), roto.setups[0].name], back === 'rename' ? [was, 'other'] : [71, 'demo'], back);
    assert.ok(doc.problems.size, back);
    roto.latencyMs = 0;
    await new Promise((r) => setTimeout(r, 200));
    if (back === 'preview') editor.endPreview();
    else editor.undo();
    await editor.settled();
    assert.deepEqual([colour(roto, 0), roto.setups[0].name, doc.problems.size], [was, 'demo', 0], back);
  }
});

test('replace: a whole setup goes to Roto, name too; one undo step brings the old one back', async () => {
  const { roto, editor } = await live();
  const other = sampleSetup();
  Object.assign(other, { name: 'a name too long for Roto', index: 9 });
  other.knobs[31] = null;
  const doc = await editor.openRoto(5);
  assert.equal(editor.differences(doc, other).changes.length, 10);
  assert.equal(editor.replace(doc, other), true);
  await editor.settled();
  assert.equal(roto.setups[5].name, 'a name too l');
  assert.equal(editor.names[5], 'a name too l');
  assert.equal(doc.setup.index, 5);
  for (const kind of ['knobs', 'buttons']) other[kind].forEach((c, i) => assert.ok(sameControl(roto.setups[5][kind][i], c), `${kind} ${i}`));
  assert.equal(editor.replace(doc, other), false);   // it's all there
  editor.undo();
  assert.equal(editor.canUndo, false);
  await editor.settled();
  assert.equal(roto.setups[5].name, 'SETUP 06');
  assert.ok(roto.setups[5].knobs.every((c) => c === null));
  editor.redo();
  await editor.settled();
  assert.equal(roto.setups[5].knobs[0].controlName, 'Cutoff');
});

test('replace: controls left out of the new setup are cleared', async () => {
  const { roto, editor, doc } = await live();
  editor.replace(doc, { ...sampleSetup(), knobs: Array(32).fill(null) });
  await editor.settled();
  assert.ok(roto.setups[0].knobs.every((c) => c === null));
  assert.equal(roto.setups[0].buttons[0].controlName, 'Hold');
});

test('readAll: 64 setups as Roto holds them, an edit on its way included; nothing is previewed meanwhile', async () => {
  const { roto, editor, doc } = await live({ latencyMs: 1 });
  editor.preview(doc, [{ kind: 'knobs', index: 0, as: (c) => ({ ...c, colorScheme: 71 }) }]);
  editor.edit(doc, [channel(doc, 0, 12)]);
  const seen = [];
  const reading = editor.readAll((n) => {
    seen.push(n);
    if (n === 0) editor.preview(doc, [{ kind: 'knobs', index: 1, as: (c) => ({ ...c, colorScheme: 71 }) }]);
  });
  const setups = await reading;
  assert.equal(setups.length, 64);
  assert.deepEqual([setups[0].knobs[0].controlChannel, setups[0].knobs[0].colorScheme, setups[0].knobs[1].colorScheme], [12, 1, 21]);
  assert.deepEqual([setups[0].name, setups[63].name, seen.length], ['demo', 'SETUP 64', 64]);
  assert.equal(editor.docs.size, 1);
  roto.silent = true;
  await assert.rejects(editor.readAll(), /no reply|timeout|answer/i);
  assert.equal(editor.exporting, false);
});

test('Roto unplugged half way: the setup is kept as a file, its undo steps too, and can be written back', async () => {
  let deaf = false;
  const { roto, editor, doc } = await live({ fault: (key, d) => (deaf && key === 0x0207 && d[1] >= 2 ? 'silent' : undefined) });
  const link2 = () => new RotoLink(roto, { onMessage: (m) => editor.rotoMessage(m), timeoutMs: 50, quietMs: 20 });
  await editor.openRoto(3);   // all of it on Roto: not kept
  deaf = true;
  editor.link.slowTimeoutMs = 50;
  editor.openRoto(0);
  editor.edit(doc, [0, 1, 2, 3].map((i) => channel(doc, i, 14)));
  await editor.settled();
  const rescued = editor.detach();
  assert.deepEqual(rescued.map((d) => [d.fileName, d.edited, d.si]), [['demo (not on Roto).json', true, 0]]);
  const [file] = rescued;
  assert.equal(editor.open, file);
  assert.deepEqual(editor.detach(), []);   // not twice
  editor.undo();
  assert.equal(file.setup.knobs[0].controlChannel, 1);
  editor.redo();
  deaf = false;
  const link = link2();
  editor.attach(link, await readInfo(link));
  editor.setNames(await readSetupNames(link));
  const back = await editor.openRoto(0);
  assert.deepEqual(editor.differences(back, file.setup).changes.map((c) => c.index), [2, 3]);   // 0 and 1 got there
  editor.replace(back, file.setup);
  await editor.settled();
  assert.equal(roto.setups[0].knobs[3].controlChannel, 14);
});

test('asDrafts: the files, and the setups Roto does not hold as they are here', async () => {
  let deaf = false;
  const { editor, link, doc } = await live({ fault: (key) => (deaf && key === 0x0207 ? 'silent' : undefined) });
  link.slowTimeoutMs = 50;
  await editor.openRoto(3);
  const file = editor.openFile(sampleSetup(), 'a.json');
  assert.deepEqual(editor.asDrafts(), [file]);
  deaf = true;
  editor.edit(doc, [channel(doc, 0, 14)]);
  const names = () => editor.asDrafts().map((d) => [d.fileName, d.edited]);
  assert.deepEqual(names(), [['a.json', false], ['demo (not on Roto).json', true]]);   // while it is on its way too
  await editor.settled();
  assert.equal(names().length, 2);
  assert.equal(editor.asDrafts()[1].setup.knobs[0].controlChannel, 14);
  deaf = false;
  await editor.sync(doc);
  assert.deepEqual(editor.asDrafts(), [file]);
});

test('Roto unplugged during a preview: what it should hold is kept', async () => {
  const { editor, doc } = await live();
  editor.preview(doc, [{ kind: 'knobs', index: 0, as: (c) => ({ ...c, colorScheme: 71 }) }]);
  await editor.settled();
  const [file] = editor.detach();
  assert.equal(file.setup.knobs[0].colorScheme, 1);
});

test('a file: edited until saved, or undone back to what was saved; closing it drops its undo steps', async () => {
  const { editor, doc } = await live();
  const file = editor.openFile(sampleSetup(), 'a.json');
  assert.equal(file.edited, false);
  editor.rename(file, 'x');
  assert.equal(file.edited, true);
  editor.undo();
  assert.equal(file.edited, false);
  editor.redo();
  editor.fileSaved(file);
  assert.equal(file.edited, false);
  editor.undo();
  assert.equal(file.edited, true);
  editor.edit(doc, [channel(doc, 0, 3)]);
  editor.closeFile(file);
  assert.deepEqual([editor.open, editor.docs.size, editor.undoStack.length], [null, 1, 1]);
  assert.throws(() => editor.closeFile(doc), /only a file/);
});

const writes = (roto, from = 0) => roto.log.slice(from).filter((f) => f[1] === 2 && [4, 7, 8, 9, 10].includes(f[2])).map((f) => f[2]);
const recolour = (doc, kind, index, colorScheme) => ({ kind, index, control: { ...doc.setup[kind][index], colorScheme } });

test('step-name guard, on unless told otherwise: no control with steps is edited, cleared or made on Roto', async () => {
  assert.equal(new Editor().stepGuard, true);
  const errors = [];
  const { roto, editor, doc } = await live({ stepGuard: true, errors });
  const before = structuredClone(doc.setup);
  const n = roto.log.length;
  const refused = [
    [recolour(doc, 'knobs', 3, 70)],                                                        // has step names
    [{ kind: 'buttons', index: 1, control: null }],
    [{ kind: 'knobs', index: 0, control: { ...doc.setup.knobs[3], controlIndex: 0 } }],    // would get them
    [{ kind: 'knobs', index: 20, control: { ...doc.setup.knobs[3], stepNames: Array(16).fill('') } }],   // steps, no names
    [recolour(doc, 'knobs', 0, 70), recolour(doc, 'knobs', 3, 70)],                           // all or nothing
  ];
  for (const changes of refused) assert.equal(editor.edit(doc, changes), false);
  assert.equal(editor.replace(doc, { ...sampleSetup(), name: 'x', buttons: Array(32).fill(null) }), false);
  await editor.settled();
  assert.deepEqual(doc.setup, before);
  assert.equal(roto.log.length, n);
  assert.equal(editor.canUndo, false);
  assert.equal(editor.refusals, 6);
  assert.ok(errors.length === 6 && errors.every((e) => e instanceof StepsGuarded));
  assert.match(errors[0].message, /nothing changed, knob 4 on page 1 uses steps$/);
  assert.equal(editor.heldBack(doc, refused[4]).length, 1);
});

test('step-name guard: controls without steps, names and files are edited as before', async () => {
  const errors = [];
  const { roto, editor, doc } = await live({ stepGuard: true, errors });
  editor.edit(doc, [channel(doc, 0, 9)]);
  editor.rename(doc, 'new');
  await editor.settled();
  assert.equal(roto.setups[0].knobs[0].controlChannel, 9);
  assert.equal(roto.setups[0].name, 'new');
  editor.undo();
  editor.undo();
  await editor.settled();
  assert.equal(roto.setups[0].knobs[0].controlChannel, 1);
  const file = editor.openFile(sampleSetup(), 'a.json');
  assert.equal(editor.edit(file, [recolour(file, 'knobs', 3, 70)]), true);
  assert.deepEqual(errors, []);
});

test('step-name guard: a preview leaves controls with steps alone', async () => {
  const { roto, editor, doc } = await live({ stepGuard: true });
  editor.preview(doc, [0, 3].map((index) => ({ kind: 'knobs', index, as: (c) => ({ ...c, colorScheme: 71 }) })));
  await editor.settled();
  assert.deepEqual([0, 3].map((i) => roto.setups[0].knobs[i].colorScheme), [71, 13]);
  const n = roto.log.length;
  editor.preview(doc, [{ kind: 'knobs', index: 3, as: () => null }]);
  editor.endPreview();
  await editor.settled();
  assert.deepEqual(writes(roto, n), [7]);   // knob 1 gets its colour back
  assert.equal(doc.problems.size, 0);
});

test('step-name guard: an undo step made while it was off waits until it is off again', async () => {
  const { roto, editor, doc } = await live();
  editor.edit(doc, [recolour(doc, 'knobs', 3, 70)]);
  await editor.settled();
  await editor.openRoto(1);
  editor.setStepGuard(true);
  const n = roto.log.length;
  assert.equal(editor.undo(), false);
  assert.equal(editor.open, doc);   // what the message is about is on screen
  await editor.settled();
  assert.equal(roto.log.length, n);
  assert.equal(doc.setup.knobs[3].colorScheme, 70);
  editor.setStepGuard(false);
  assert.equal(editor.undo(), true);
  await editor.settled();
  assert.equal(roto.setups[0].knobs[3].colorScheme, 13);
});

test('step-name guard: what Roto does not hold yet is held back too, and goes once the guard is off', async () => {
  let deaf = true;
  const { roto, editor, doc } = await live({ fault: (key, d) => (deaf && key === 0x0207 && d[1] === 3 ? 'silent' : undefined) });
  editor.link.slowTimeoutMs = 50;
  editor.edit(doc, [{ kind: 'knobs', index: 3, control: defaultKnob(3) }]);   // no answer: Roto may hold the old one or this
  await editor.settled();
  deaf = false;
  editor.setStepGuard(true);
  const n = roto.log.length;
  await editor.sync(doc);
  assert.deepEqual(writes(roto, n), []);
  assert.match(doc.problems.get('knobs:3'), /held back/);
  editor.setStepGuard(false);
  await editor.settled();
  assert.ok(sameControl(roto.setups[0].knobs[3], defaultKnob(3)));
  assert.equal(doc.problems.size, 0);
});
