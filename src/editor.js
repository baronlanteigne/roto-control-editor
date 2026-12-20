// The editor's state, with no page attached: the setups open (docs), undo / redo, and Live writes to Roto.
// A doc is one setup: from Roto (source 'roto', written back Live) or from a file (source 'file', edited here only).
// A doc from Roto keeps the link it was read with: once another link is attached it is dropped, and writes no more.

import { readSetup, writeSetup, selectSetup, selectPage, readMode, readWhere, WriteFailed } from './device.js';
import { decodeMessage } from './protocol.js';
import { SETUP_COUNT, PAGE_SIZE, clampName } from './model.js';
import { trimStepNames } from './fields.js';
import { setupToFile, fileNameFor } from './files.js';
import { latest } from './follow.js';

const KINDS = ['knobs', 'buttons'];
const UNDO_LIMIT = 500;
const BATCH_MS = 1000;   // a long write lets reads and page changes in this often
const clone = (x) => (x == null ? null : structuredClone(x));

/** Two controls (or nulls) hold the same values, whatever their key order. */
export function sameControl(a, b) {
  if (!a || !b) return !a && !b;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
}

/** A copy of a control as Roto stores it in this slot. */
const inSlot = (control, index) => control && trimStepNames({ ...clone(control), controlIndex: index });

const hasSteps = (control) => (control?.hapticSteps ?? 0) > 0;

/** The step-name guard refused an edit. held: the changes it was about. */
export class StepsGuarded extends Error {
  constructor(held) {
    const { kind, index } = held[0];
    const first = `${kind === 'knobs' ? 'knob' : 'button'} ${index % PAGE_SIZE + 1} on page ${Math.floor(index / PAGE_SIZE) + 1}`;
    super(`Step-name guard: nothing changed, ${held.length === 1 ? `${first} uses steps` : `${held.length} controls use steps (${first}, …)`}`);
    this.name = 'StepsGuarded';
    this.held = held;
  }
}

const rescuedName = (setup) => fileNameFor(setup).replace(/\.json$/, ' (not on Roto).json');

export const slotKey = (kind, index) => `${kind}:${index}`;
const whatKey = (what) => (what.kind ? slotKey(what.kind, what.index) : 'name');

export class Editor {
  /**
   * onChange(): something on screen changed. onError(error): a write went wrong, the step-name guard refused an edit, or
   * onChange threw. A throw from either is logged.
   * stepGuard: no control with steps is written to Roto, or cleared there. Roto (fw 4.0.0) shares step names between
   * controls, so such a write can change them in other setups (docs/device-facts.md).
   */
  constructor({ onChange = () => {}, onError = (e) => console.error(e), batchMs = BATCH_MS, stepGuard = true } = {}) {
    this.batchMs = batchMs;
    this.stepGuard = stepGuard;
    this.refusals = 0;        // counts the edits the guard refused: the inputs are drawn again with the old values
    this.onChange = onChange;
    this.onError = onError;
    this.link = null;
    this.names = [];          // Roto's setup names
    this.docs = new Map();    // id → doc
    this.openId = null;       // the doc on screen
    this.rotoSetup = null;    // the setup Roto shows: from its messages, and from shows that went through
    this.rotoMode = 0;
    this.rotoPage = 0;        // the page Roto shows: the same
    this.follow = true;       // open the setup Roto changes to
    this.closing = false;     // disconnecting: writes running finish, nothing new starts
    this.previewing = null;   // { doc, as: Map(slotKey → control => what Roto shows instead) }
    this.setupMessages = 0;   // counts Roto's setup messages: a SET SETUP answered after one can't say where Roto is
    this.exporting = false;   // readAll is running: nothing is previewed
    this.undoStack = [];      // { id, label, before, after }, each side { changes, name } (name undefined: not changed)
    this.redoStack = [];
    this.fileCount = 0;
    this._goTo = latest(({ si, page }) => this._reveal(si, page));
  }

  get open() {
    return this.docs.get(this.openId) ?? null;
  }

  /** Roto answered (info from readInfo). Its setups will be read afresh; their old undo steps go. */
  attach(link, { mode, page, current }) {
    Object.assign(this, { link, rotoMode: mode, rotoPage: page, rotoSetup: current, names: [], closing: false, previewing: null });
    const onDrop = link.onDrop;
    link.onDrop = (error) => {   // Roto's messages were ignored while the line went quiet: read where it is again
      onDrop.call(link, error);
      this._readWhere(link);
    };
    for (const [id, doc] of this.docs) if (doc.source === 'roto') this.docs.delete(id);
    const kept = (entry) => this.docs.has(entry.id);
    this.undoStack = this.undoStack.filter(kept);
    this.redoStack = this.redoStack.filter(kept);
    if (!this.docs.has(this.openId)) this.openId = null;
    this._changed();
  }

  setNames(names) {
    this.names = [...names];
    this._changed();
  }

  /** Disconnecting: Roto's setups can't be edited any more; writes running finish (with edits made before). */
  beginClose() {
    this.endPreview();
    this.closing = true;
    this._goTo.cancel();
    this._changed();
  }

  /**
   * Roto went away or was disconnected: its setups stay on screen, read-only; their undo steps go (a new Roto reads them
   * afresh). One that Roto doesn't hold as it is here (a write cut short, or refused) becomes a file, with its undo steps.
   * Returns those files.
   */
  detach() {
    Object.assign(this, { link: null, rotoSetup: null, closing: false, previewing: null });
    const rescued = this._notOnRoto().map((doc) => this._toFile(doc));
    const kept = (entry) => this.docs.get(entry.id)?.source === 'file';
    this.undoStack = this.undoStack.filter(kept);
    this.redoStack = this.redoStack.filter(kept);
    this._changed();
    return rescued;
  }

  /** The setups Roto doesn't hold as they are here. */
  _notOnRoto() {
    return [...this.docs.values()].filter((doc) => {
      const { changes, name } = this.unsent(doc);
      return changes.length > 0 || name !== undefined;
    });
  }

  /** What to keep when the page goes away: the files, and as files the setups Roto doesn't hold as they are here. */
  asDrafts() {
    const files = [...this.docs.values()].filter((d) => d.source === 'file');
    return [...files, ...this._notOnRoto().map(({ setup }) => ({ setup, fileName: rescuedName(setup), edited: true }))];
  }

  _toFile(doc) {
    const file = this._addFile(doc.setup, rescuedName(doc.setup), true);
    for (const entry of [...this.undoStack, ...this.redoStack]) if (entry.id === doc.id) entry.id = file.id;
    if (this.openId === doc.id) this.openId = file.id;
    this.docs.delete(doc.id);
    return file;
  }

  /** doc is open (not dropped by attach), read, and a file's or the attached Roto's. */
  canEdit(doc) {
    if (!doc || this.docs.get(doc.id) !== doc || doc.state !== 'ready') return false;
    return doc.source === 'file' || (this._live(doc) && !this.closing);
  }

  get canUndo() { return this._ready(this.undoStack.at(-1)); }

  get canRedo() { return this._ready(this.redoStack.at(-1)); }

  /** Opens setup si of Roto: read once, then from the cache; a read that failed is tried again. Resolves with the doc. */
  openRoto(si) {
    const id = `roto:${si}`;
    this.openId = id;
    let doc = this.docs.get(id);
    if (!doc || doc.state === 'failed') {
      doc = {
        id, source: 'roto', si, link: this.link, setup: null, onRoto: null, state: 'reading', error: null, problems: new Map(),
        reading: null, writing: null, progress: null, again: false,
      };
      this.docs.set(id, doc);
      doc.reading = this._read(doc).finally(() => {
        doc.reading = null;
        this._changed();
      });
    }
    this._changed();
    return doc.reading ?? Promise.resolve(doc);
  }

  async _read(doc) {
    try {
      if (!doc.link) throw new Error('Roto isn\'t connected');
      const setup = await readSetup(doc.link, doc.si, this.names[doc.si]);
      Object.assign(doc, { setup, onRoto: clone(setup), state: 'ready' });
      if (this._live(doc)) this.names[doc.si] = setup.name;   // not the names of a Roto attached since
    } catch (e) {
      Object.assign(doc, { state: 'failed', error: e });
    }
    return doc;
  }

  /** A setup from a file: edited here only. edited: it holds changes no file has. */
  openFile(setup, fileName, { edited = false } = {}) {
    const doc = this._addFile(setup, fileName, edited);
    this.openId = doc.id;
    this._changed();
    return doc;
  }

  _addFile(setup, fileName, edited) {
    const id = `file:${++this.fileCount}`;
    const doc = {
      id, source: 'file', si: setup.index, setup, onRoto: null, state: 'ready', error: null, problems: new Map(), fileName,
      edited, saved: edited ? null : setupToFile(setup), reading: null, writing: null, progress: null, again: false,
    };
    this.docs.set(id, doc);
    return doc;
  }

  /** The file was saved as it is now. */
  fileSaved(doc) {
    Object.assign(doc, { edited: false, saved: setupToFile(doc.setup) });
    this._changed();
  }

  /** Takes a file off the list, with its undo steps. */
  closeFile(doc) {
    if (doc.source !== 'file') throw new TypeError('only a file can be closed');
    this.docs.delete(doc.id);
    const others = (entry) => entry.id !== doc.id;
    this.undoStack = this.undoStack.filter(others);
    this.redoStack = this.redoStack.filter(others);
    if (this.openId === doc.id) this.openId = null;
    this._changed();
  }

  /** On again, a batch being sent still finishes (batchMs). Off, what was held back goes out. */
  setStepGuard(on) {
    if (on) this.endPreview();
    this.stepGuard = on;
    if (!on) for (const doc of this.docs.values()) this.sync(doc);
    this._changed();
  }

  /** The changes the step-name guard holds back: on Roto, with steps before or after. Files can be edited freely. */
  heldBack(doc, changes) {
    if (!this.stepGuard || doc?.source !== 'roto' || doc.state !== 'ready') return [];
    return changes.filter(({ kind, index, control }) => [control, doc.setup[kind][index], doc.onRoto[kind][index]].some(hasSteps));
  }

  /** True if the guard refuses these changes, all of them; says so (onError). */
  _refused(doc, changes) {
    const held = this.heldBack(doc, changes);
    if (!held.length) return false;
    this.refusals++;
    this._report(new StepsGuarded(held));
    this._changed();
    return true;
  }

  /** changes: [{ kind, index, control }] (control null = clear the slot). One undo step. False if nothing changed, or the guard refused it. */
  edit(doc, changes, label = 'edit') {
    this._check(doc);
    const after = changes.map(({ kind, index, control }) => ({ kind, index, control: inSlot(control, index) }));
    if (after.every(({ kind, index, control }) => sameControl(control, doc.setup[kind][index]))) return false;
    if (this._refused(doc, after)) return false;
    return this._do(doc, label, { changes: after });
  }

  /** The setup's name, cut to 12 bytes. One undo step. False if nothing changed. */
  rename(doc, name) {
    this._check(doc);
    const after = clampName(name);
    if (after === doc.setup.name) return false;
    return this._do(doc, 'rename', { changes: [], name: after });
  }

  /** What replace(doc, setup) would change: { changes: [{ kind, index, control }], name } (name undefined: the same). */
  differences(doc, setup) {
    const changes = KINDS.flatMap((kind) => setup[kind].map((control, index) => ({ kind, index, control: inSlot(control, index) }))
      .filter(({ index, control }) => !sameControl(control, doc.setup[kind][index])));
    const name = clampName(setup.name);
    return { changes, name: name === doc.setup.name ? undefined : name };
  }

  /** doc gets every control and the name of another setup: "Write to setup N". One undo step. False if nothing changed, or the guard refused it. */
  replace(doc, setup) {
    this._check(doc);
    const { changes, name } = this.differences(doc, setup);
    if (!changes.length && name === undefined) return false;
    if (this._refused(doc, changes)) return false;
    return this._do(doc, 'write', { changes, name });
  }

  undo() { return this._step(this.undoStack, this.redoStack, 'before'); }

  redo() { return this._step(this.redoStack, this.undoStack, 'after'); }

  /**
   * Shows something on Roto without editing it: no undo step, and the setup here stays as it is. items: [{ kind, index,
   * as }]; as(control, null if unused) → the control Roto shows instead (null = unused). Replaces the preview before; []
   * ends it, and Roto gets back what the setup holds. Only for Roto's setups. What the guard holds back isn't shown.
   */
  preview(doc, items) {
    const before = this.previewing?.doc;
    const on = items.length > 0 && doc.source === 'roto' && this.canEdit(doc) && !this.exporting;
    const free = ({ kind, index, as }) => !this.heldBack(doc, [{ kind, index, control: as(doc.setup[kind][index]) }]).length;
    this.previewing = on ? { doc, as: new Map(items.filter(free).map(({ kind, index, as }) => [slotKey(kind, index), as])) } : null;
    for (const d of new Set([before, this.previewing?.doc])) if (d) this.sync(d);
  }

  endPreview() {
    if (this.previewing) this.preview(this.previewing.doc, []);
  }

  /** What Roto should hold in a slot: the setup's control, or the preview of it. */
  _wanted(doc, kind, index) {
    const control = doc.setup[kind][index];
    const as = this.previewing?.doc === doc && this.previewing.as.get(slotKey(kind, index));
    return as ? as(control) : control;
  }

  /** What Roto doesn't hold yet (a preview counts): { changes: [{ kind, index, control }], name } (name undefined: unchanged). */
  unsent(doc) {
    const changes = [];
    if (doc.source !== 'roto' || doc.state !== 'ready') return { changes, name: undefined };
    for (const kind of KINDS) {
      doc.setup[kind].forEach((_, index) => {
        const control = this._wanted(doc, kind, index);
        if (!sameControl(control, doc.onRoto[kind][index])) changes.push({ kind, index, control: clone(control) });
      });
    }
    return { changes, name: doc.setup.name === doc.onRoto.name ? undefined : doc.setup.name };
  }

  /**
   * Live: sends what Roto doesn't hold yet, in batches of batchMs: between two, whatever waits for the link goes (a read,
   * a page change). An edit made meanwhile ends the batch after the control being sent, and the next batch starts from
   * the setup as it is then: undo doesn't wait for a long write to finish. doc.progress: { done, total }.
   */
  sync(doc) {
    if (doc.source !== 'roto' || doc.state !== 'ready' || !this._live(doc)) return Promise.resolve();
    if (doc.writing) {
      doc.again = true;
      return doc.writing;
    }
    doc.writing = (async () => {
      const refused = new Set();   // not sent again in this run, unless an edit comes
      doc.progress = { done: 0, total: 0 };
      let more = true;
      while (more && this._live(doc)) {
        doc.again = false;
        more = await this._write(doc, refused);
        if (doc.again) {
          more = true;
          refused.clear();
        }
      }
    })().finally(() => {
      doc.writing = null;
      doc.progress = null;
      this._changed();
    });
    this._changed();
    return doc.writing;
  }

  /** A message from Roto (RotoLink's onMessage): SEL picked a setup, or the arrows changed the page. */
  rotoMessage(message) {
    const m = decodeMessage(message);
    if (m.kind === 'setup' || m.kind === 'mode') this._goTo.cancel();   // a target waiting would send Roto back
    if (m.kind === 'setup' && m.setup < SETUP_COUNT) {
      this.setupMessages++;
      this.rotoSetup = m.setup;
      this._readPage();   // Roto may show another page in the new setup
      if (this.follow && this.link) this.openRoto(m.setup);
    } else if (m.kind === 'mode') {
      this.rotoMode = m.mode;
      this.rotoPage = m.page;
    }
    this._changed();
  }

  /** Roto shows setup si. */
  async show(si) {
    const link = this._attached();
    const messages = this.setupMessages;
    await selectSetup(link, si);
    if (link !== this.link) return;   // a Roto attached since
    if (messages !== this.setupMessages) return this._readWhere(link);   // a SEL on Roto meanwhile: which came last?
    this.rotoSetup = si;
    await this._readPage();
  }

  /** After a setup change: the page isn't known until Roto says (null meanwhile). Failures leave it unknown. */
  _readPage() {
    const link = this.link;
    if (!link) return Promise.resolve();
    this.rotoPage = null;
    const read = readMode(link).then(({ mode, page }) => {
      if (link === this.link) Object.assign(this, { rotoMode: mode, rotoPage: page });
    }, () => {}).finally(() => {
      if (this.pageRead === read) this.pageRead = null;
      this._changed();
    });
    this.pageRead = read;
    return read;
  }

  /** Roto shows this page (of the setup it shows). */
  async showPage(page) {
    const link = this._attached();
    await selectPage(link, this.rotoMode, page);
    if (link === this.link) this.rotoPage = page;
    this._changed();
  }

  /**
   * Roto follows what is selected here: it shows setup si, and page if given; what it shows already isn't sent. Latest
   * wins: while one goes out, only the newest target waits (latest). Resolves once done or replaced; nothing without Roto.
   */
  goTo(si, page) {
    return this._goTo({ si, page });
  }

  /**
   * Export All: every setup as Roto holds it, read afresh, names too (nothing here is opened or changed). An edit on its
   * way goes out before its setup is read. onProgress(setups read so far). Throws if Roto goes away meanwhile.
   */
  async readAll(onProgress = () => {}) {
    const link = this._attached();
    this.endPreview();
    this.exporting = true;
    try {
      const setups = [];
      for (let si = 0; si < SETUP_COUNT; si++) {
        onProgress(si);
        while (this.docs.get(`roto:${si}`)?.writing) await this.docs.get(`roto:${si}`).writing;
        if (link !== this.link || this.closing) throw new Error('Roto went away');
        setups.push(await readSetup(link, si));
      }
      return setups;
    } finally {
      this.exporting = false;
    }
  }

  /** Every read and write started so far has finished. */
  async settled() {
    for (;;) {
      const busy = [...this.docs.values()].flatMap((d) => [d.reading, d.writing]).concat(this.pageRead, this.whereRead).filter(Boolean);
      if (!busy.length) return;
      await Promise.allSettled(busy);
    }
  }

  /** Looks at what Roto shows when its turn comes, not when it was asked for: a SEL on Roto may have come in between. */
  async _reveal(si, page) {
    if (!this.link || this.closing) return;
    if (si !== this.rotoSetup) await this.show(si);
    if (page !== undefined && page !== this.rotoPage) await this.showPage(page);
  }

  /**
   * Where Roto is, read again: after a drop (its messages were ignored while the line went quiet), or when a SEL crossed
   * a SET SETUP. Not twice at once (a drop during this read doesn't start another).
   */
  _readWhere(link) {
    if (this.whereRead || link !== this.link) return this.whereRead ?? Promise.resolve();
    this.whereRead = readWhere(link).then(({ current, mode, page }) => {
      if (link !== this.link) return;
      Object.assign(this, { rotoMode: mode, rotoPage: page });
      if (current !== this.rotoSetup) {
        this.rotoSetup = current;
        if (this.follow) this.openRoto(current);
      }
    }, () => {}).finally(() => {
      this.whereRead = null;
      this._changed();
    });
    return this.whereRead;
  }

  _check(doc) {
    if (this.canEdit(doc)) return;
    if (doc && this.docs.get(doc.id) !== doc) throw new Error('That setup isn\'t open any more: Roto was connected again');
    if (doc?.state !== 'ready') throw new Error('That setup isn\'t read yet');
    throw new Error('Roto isn\'t connected: its setups can\'t be edited');
  }

  /** doc is open, and the link it was read with is the one attached: its writes can go out. */
  _live(doc) {
    return !!doc.link && doc.link === this.link && this.docs.get(doc.id) === doc;
  }

  _attached() {
    if (!this.link) throw new Error('Roto isn\'t connected');
    return this.link;
  }

  _ready(entry) {
    return !!entry && this.canEdit(this.docs.get(entry.id));
  }

  _step(from, to, side) {
    if (!this._ready(from.at(-1))) return false;
    const doc = this.docs.get(from.at(-1).id);
    this.openId = doc.id;   // refused too: the message is about this setup
    if (this._refused(doc, from.at(-1)[side].changes)) return false;   // the step stays, for when the guard is off
    const entry = from.pop();
    to.push(entry);
    this._put(doc, entry[side]);
    return true;
  }

  /** One undo step. after: { changes, name } (name undefined: not changed). */
  _do(doc, label, after) {
    const before = {
      changes: after.changes.map(({ kind, index }) => ({ kind, index, control: clone(doc.setup[kind][index]) })),
      name: after.name === undefined ? undefined : doc.setup.name,
    };
    this.undoStack.push({ id: doc.id, label, before, after });
    if (this.undoStack.length > UNDO_LIMIT) this.undoStack.shift();
    this.redoStack = [];
    this._put(doc, after);
    return true;
  }

  _put(doc, { changes, name }) {
    for (const { kind, index, control } of changes) doc.setup[kind][index] = clone(control);
    if (name !== undefined) {
      doc.setup.name = name;
      if (doc.source === 'roto') this.names[doc.si] = name;
    }
    if (doc.source === 'file') doc.edited = setupToFile(doc.setup) !== doc.saved;
    this._changed();
    this.sync(doc);
  }

  /** One batch. Resolves with true if some is left to send. skip: keys Roto refused in this run (added to here). */
  async _write(doc, skip) {
    const all = this.unsent(doc);
    // a mark on what Roto holds again (an undo back to its value) goes now: no write will clear it
    const due = new Set([...all.changes.map(whatKey), ...(all.name === undefined ? [] : ['name'])]);
    for (const key of doc.problems.keys()) if (!due.has(key)) doc.problems.delete(key);
    const held = new Set(this.heldBack(doc, all.changes).map(whatKey));   // made with the guard off
    for (const key of held) doc.problems.set(key, 'not on Roto: held back by the step-name guard');
    const changes = all.changes.filter((c) => !skip.has(whatKey(c)) && !held.has(whatKey(c)));
    const name = skip.has('name') ? undefined : all.name;
    const sent = [...(name === undefined ? [] : [{ name }]), ...changes];
    if (!sent.length) return false;
    const { progress } = doc;
    progress.total = progress.done + sent.length;
    const started = performance.now();
    const onDone = (what, error) => {
      if (error) {
        skip.add(whatKey(what));
        doc.problems.set(whatKey(what), `Roto refused it: ${error.message}`);
      } else {   // Roto holds it now
        if (what.kind) doc.onRoto[what.kind][what.index] = clone(what.control);
        else doc.onRoto.name = what.name;
        doc.problems.delete(whatKey(what));
      }
      progress.done++;
      this._changed();
    };
    const before = progress.done;
    try {
      await writeSetup(doc.link, doc.si, { changes, name, onDone, stop: () => doc.again || performance.now() - started >= this.batchMs });
      return progress.done - before < sent.length;
    } catch (e) {
      if (e instanceof WriteFailed && e.uncertain) this._forget(doc, e.uncertain);
      const lost = e instanceof WriteFailed ? [e.uncertain, ...e.unsent].filter(Boolean) : sent;
      for (const what of lost) doc.problems.set(whatKey(what), `not on Roto: ${(e.cause ?? e).message}`);
      if (this.docs.get(doc.id) === doc) this._report(e);   // not about a setup dropped by a Roto attached since
      return false;
    } finally {
      this._changed();
    }
  }

  /** It was sent, but Roto's answer never came: it may hold it or not. Whatever should be there counts as unsent. */
  _forget(doc, what) {
    const unknown = { unknown: true };   // equal to no control and no name
    if (!what.kind) {
      doc.onRoto.name = unknown;
      return;
    }
    const slots = doc.onRoto[what.kind];
    unknown.hapticSteps = Math.max(slots[what.index]?.hapticSteps ?? 0, what.control?.hapticSteps ?? 0);   // it may have steps: the guard
    slots[what.index] = unknown;
  }

  _changed() {
    try {
      this.onChange();
    } catch (e) {
      this._report(e);
    }
  }

  /** onError, guarded: a throw there would stop a write loop half way, or reject a promise nobody waits on. */
  _report(e) {
    try {
      this.onError(e);
    } catch (x) {
      console.error(x, e);
    }
  }
}
