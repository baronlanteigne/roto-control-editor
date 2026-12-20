import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Drafts } from '../src/drafts.js';
import { Editor } from '../src/editor.js';
import { setupToFile } from '../src/files.js';
import { sampleSetup } from '../src/sample.js';

/** localStorage, with room for so many characters. */
class FakeStorage {
  constructor(room = Infinity) { Object.assign(this, { map: new Map(), room, writes: 0 }); }
  get length() { return this.map.size; }
  key(i) { return [...this.map.keys()][i] ?? null; }
  getItem(k) { return this.map.get(k) ?? null; }
  removeItem(k) { this.map.delete(k); }
  setItem(k, v) {
    if ([...this.map].reduce((n, [key, x]) => n + (key === k ? 0 : x.length), v.length) > this.room) throw new Error('QuotaExceededError');
    this.writes++;
    this.map.set(k, v);
  }
}
const named = (name) => ({ ...sampleSetup(), name });
const files = (editor) => [...editor.docs.values()].filter((d) => d.source === 'file');

test('files come back after a reload, in order, with their edits', () => {
  const storage = new FakeStorage();
  const editor = new Editor();
  const drafts = new Drafts(() => storage);
  const a = editor.openFile(named('a'), 'a.json');
  editor.openFile({ ...named('b'), extra: { futureThing: 1 } }, 'b.json');
  editor.rename(a, 'changed');
  assert.equal(drafts.sync(files(editor)), true);
  const back = new Drafts(() => storage).load();
  assert.deepEqual(back.map((d) => [d.setup.name, d.fileName, d.edited]), [['changed', 'a.json', true], ['b', 'b.json', false]]);
  assert.deepEqual(back.map((d) => setupToFile(d.setup)), files(editor).map((d) => setupToFile(d.setup)));
});

test('only what changed is written; a file closed is forgotten', () => {
  const storage = new FakeStorage();
  const editor = new Editor();
  const drafts = new Drafts(() => storage);
  const a = editor.openFile(named('a'), 'a.json');
  const b = editor.openFile(named('b'), 'b.json');
  drafts.sync([a, b]);
  drafts.sync([a, b]);
  assert.equal(storage.writes, 2);
  editor.rename(b, 'c');
  drafts.sync([a, b]);
  assert.equal(storage.writes, 3);
  assert.equal(storage.length, 2);   // b still has its key
  drafts.sync([b]);
  assert.deepEqual(new Drafts(() => storage).load().map((d) => d.setup.name), ['c']);
});

test('a file that came back goes on under its key', () => {
  const storage = new FakeStorage();
  const editor = new Editor();
  new Drafts(() => storage).sync([editor.openFile(named('a'), 'a.json')]);
  const drafts = new Drafts(() => storage);
  const [draft] = drafts.load();
  const doc = editor.openFile(draft.setup, draft.fileName, draft);
  drafts.adopt(doc, draft);
  drafts.sync([doc]);
  assert.equal(storage.writes, 1);   // nothing new
  editor.rename(doc, 'z');
  drafts.sync([doc]);
  assert.equal(storage.length, 1);
});

test('what can\'t be read is left out, and left alone', () => {
  const storage = new FakeStorage();
  storage.setItem('roto-file:1', 'nope');
  storage.setItem('roto-file:2', '{"fileName":"x","setup":{"type":"PLUGIN"}}');
  storage.setItem('roto-colours', '{}');
  const drafts = new Drafts(() => storage);
  assert.deepEqual(drafts.load(), []);
  drafts.sync([]);
  assert.equal(storage.length, 3);
});

test('storage full or off: sync says so, and keeps what fits', () => {
  const editor = new Editor();
  const a = editor.openFile(named('a'), 'a.json');
  const b = editor.openFile(named('b'), 'b.json');
  const storage = new FakeStorage(JSON.stringify(JSON.parse(setupToFile(a.setup))).length + 200);
  assert.equal(new Drafts(() => storage).sync([a, b]), false);
  assert.deepEqual(new Drafts(() => storage).load().map((d) => d.setup.name), ['a']);
  const off = new Drafts(() => { throw new Error('blocked'); });
  assert.deepEqual(off.load(), []);
  assert.equal(off.sync([a]), false);
});
