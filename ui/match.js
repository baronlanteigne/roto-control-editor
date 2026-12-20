// "Match colours": 8 palette colours at a time on a spare setup of Roto, and here the swatches to adjust until they look
// the same. Roto shows them as a preview (Editor.preview), so the spare setup gets its own controls back at the end.

import { ROUNDS, coloursOf, roundItems, firstOpenRound, spareSetup } from '../src/match.js';
import { parseLooks, SURFACES } from '../src/looks.js';
import { hexToHsv, hsvToHex, isHex } from '../src/colour.js';
import { PALETTE } from '../src/palette.js';
import { SETUP_COUNT, PAGE_SIZE } from '../src/model.js';
import { el } from './dom.js';
import { looks, saveLooks, resetLooks, isShipped } from './looks.js';

const NAMES = { screen: 'Screens', led: 'LEDs' };
const SLIDERS = [['Hue', 360], ['Saturation', 100], ['Brightness', 100]];

export class MatchView {
  /** root: shown instead of the editor while open. say(text, bad). onClose(): draw the editor again. */
  constructor(root, editor, { say, onClose }) {
    Object.assign(this, { root, editor, say, onClose, run: null, starting: false });
  }

  get isOpen() { return !this.root.hidden; }

  open() {
    this.root.hidden = false;
    this._drawStart();
  }

  /** Roto gets its setup back and shows what it showed before. */
  async close() {
    const { run, editor } = this;
    if (run) this._store();
    this.run = null;
    this.root.hidden = true;
    this.root.replaceChildren();
    if (run && editor.link === run.link) {
      editor.endPreview();
      if (editor.docs.has(run.back.openId)) editor.openId = run.back.openId;
      this.onClose();
      if (!editor.closing) await this._try(() => editor.goTo(run.back.setup, run.back.page ?? undefined));
    }
    this.onClose();
  }

  /** Something changed in the editor: Roto gone, another setup picked on it, a write going on. */
  update() {
    const { run, editor } = this;
    if (!run) {
      if (this.startButton) this.startButton.disabled = !editor.link || editor.closing || this.starting;
      return;
    }
    if (editor.closing) return void this.close();
    if (editor.link !== run.link) {
      const si = run.doc.si + 1;
      this.close();
      this.say(`Roto went away while matching: page 1 of setup ${si} may still show the colours. Its own controls are under Files: write them back once Roto is there. What you matched is kept.`, true);
      return;
    }
    const here = editor.rotoSetup === run.doc.si && editor.rotoPage === 0 && editor.previewing?.doc === run.doc;
    const problem = [...run.doc.problems.values()][0];
    run.state.replaceChildren(...(problem ? [el('span', { className: 'bad', textContent: problem })]
      : run.doc.writing ? ['Sending the colours…']
        : here ? [`On Roto: setup ${run.doc.si + 1}, page 1`]
          : [el('button', { textContent: `Show setup ${run.doc.si + 1} on Roto`, onclick: () => this._try(() => this._show()) })]));
  }

  async _try(fn) {
    try {
      await fn();
    } catch (e) {
      this.say(e.message, true);
    }
  }

  _drawStart() {
    const { editor } = this;
    const spare = spareSetup(editor.names);
    const setup = el('select', {}, ...Array.from({ length: SETUP_COUNT }, (_, i) =>
      el('option', { value: String(i), textContent: `${String(i + 1).padStart(2, '0')} ${editor.names[i] ?? ''}`, selected: i === (spare ?? SETUP_COUNT - 1) })));
    this.startButton = el('button', { className: 'primary', textContent: 'Start', onclick: () => this._try(() => this._start(Number(setup.value))) });
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    file.onchange = () => this._try(async () => {
      looks.load(parseLooks(await file.files[0].text()));
      this._saved('Colours imported');
      this._drawStart();
    });
    this.root.replaceChildren(el('div', { className: 'match-start' },
      el('h2', { textContent: 'Match colours' }),
      el('p', { textContent: 'Roto\'s screens and LEDs don\'t show a colour the way your computer does. Here you adjust each swatch until it looks like Roto. The editor then draws every colour that way.' }),
      el('p', { textContent: `${ROUNDS} rounds of 8 colours. Each round makes the editor's guess for the others better, so you can stop after a few and go on another day.` }),
      el('p', { textContent: isShipped() ? 'The colours now are the ones the editor comes with, matched on another Roto. Match only if yours looks different.' : `Matched so far: ${SURFACES.map((s) => `${looks.count(s)} of ${PALETTE.length} on ${NAMES[s]}`).join(' · ')}` }),
      el('div', { className: 'field' }, el('label', { textContent: 'Spare setup' }), setup),
      el('p', { className: 'muted', textContent: 'Its page 1 shows the colours while you match, then gets its own controls back. Don\'t unplug Roto meanwhile: pick a setup you don\'t need, or save it first.' }),
      el('div', { className: 'pair' }, this.startButton, el('button', { textContent: 'Close', onclick: () => this.close() })),
      el('h3', { textContent: 'Table' }),
      el('div', { className: 'pair' },
        el('button', { textContent: 'Export', onclick: () => this._export() }),
        el('button', { textContent: 'Import…', onclick: () => file.click() }), file,
        el('button', { textContent: 'Reset…', title: 'Back to the colours the editor comes with', onclick: () => {
          if (!confirm('Forget the colours you matched in this browser? Export them first to keep them.')) return;
          resetLooks();
          this._drawStart();
        } }))));
    this.update();
  }

  async _start(si) {
    const { editor } = this;
    const back = { openId: editor.openId, setup: editor.rotoSetup, page: editor.rotoPage };
    this.starting = true;
    this.update();
    const doc = await editor.openRoto(si).finally(() => {
      this.starting = false;
      this.update();
    });
    if (doc.state !== 'ready') throw doc.error;
    if (!this.isOpen || !editor.canEdit(doc)) {   // closed, or Roto gone, while it was read
      if (editor.openId === doc.id && editor.docs.has(back.openId)) editor.openId = back.openId;
      return void this.onClose();
    }
    const page = ['knobs', 'buttons'].flatMap((kind) => doc.setup[kind].slice(0, PAGE_SIZE).map((control, index) => ({ kind, index, control })));
    if (editor.heldBack(doc, page).length) {
      if (editor.openId === doc.id && editor.docs.has(back.openId)) editor.openId = back.openId;
      throw new Error(`Step-name guard: page 1 of setup ${si + 1} uses steps, pick another spare setup`);
    }
    this.startButton = null;
    this.run = { doc, link: editor.link, back, round: 0, state: el('span', { className: 'muted' }), swatches: null, at: null };
    this._round(firstOpenRound(looks));
    await this._show();
  }

  /** The swatches are a copy: adjusting one doesn't move the others' estimates while they are being looked at. */
  _round(round) {
    const { run } = this;
    const colours = coloursOf(round);
    Object.assign(run, {
      round,
      swatches: Object.fromEntries(SURFACES.map((s) => [s, colours.map((i) => ({ i, hex: looks.look(s, i), touched: false }))])),
      at: { surface: 'screen', n: 0 },
    });
    this.editor.preview(run.doc, roundItems(round));
    this._drawRound();
  }

  /** Roto shows the round: again, if another setup was picked on it, or the person nearly left the page (which ends the preview). */
  _show() {
    const { run, editor } = this;
    if (editor.previewing?.doc !== run.doc) editor.preview(run.doc, roundItems(run.round));
    return editor.goTo(run.doc.si, 0);
  }

  /** Keeps what was adjusted in this round; all: everything in it, as it is. */
  _store(all = false) {
    const { swatches } = this.run;
    const kept = SURFACES.flatMap((s) => swatches[s].filter((w) => all || w.touched).map((w) => [s, w]));
    for (const [s, w] of kept) looks.set(s, w.i, w.hex);
    if (kept.length) this._saved('');
  }

  _saved(text) {
    if (saveLooks()) this.say(text);
    else this.say('This browser keeps nothing: export the table before you leave', true);
  }

  _go(round, all) {
    this._store(all);
    if (round < ROUNDS) return this._round(round);
    this.close();
    this.say('Every colour matched');
  }

  _drawRound() {
    const { run } = this;
    const colours = coloursOf(run.round);
    const buttons = new Map();
    const current = () => run.swatches[run.at.surface][run.at.n];
    let hsv = null;   // kept apart from the hex: at no brightness or saturation, the hue would be lost

    const hex = el('input', { type: 'text', size: 8, spellcheck: false, ariaLabel: 'Hex' });
    const sliders = SLIDERS.map(([label, max], k) => {
      const i = el('input', { type: 'range', min: 0, max, step: 1, ariaLabel: label });
      i.oninput = () => {
        hsv[k] = Number(i.value);
        put(hsvToHex(hsv));
      };
      return i;
    });
    const title = el('h3');
    const paint = (s, n) => { buttons.get(`${s}${n}`).style.background = run.swatches[s][n].hex; };
    const put = (to) => {
      Object.assign(current(), { hex: to, touched: true });
      hex.value = to;
      paint(run.at.surface, run.at.n);
    };
    const load = () => {
      hsv = hexToHsv(current().hex);
      sliders.forEach((s, k) => { s.value = hsv[k]; });
      hex.value = current().hex;
    };
    const select = (surface, n) => {
      run.at = { surface, n };
      for (const [key, b] of buttons) b.classList.toggle('on', key === `${surface}${n}`);
      title.textContent = `${surface === 'screen' ? 'Screen' : 'LED'} ${n + 1} · colour ${current().i}`;
      load();
    };
    hex.onchange = () => {
      if (isHex(hex.value.trim())) put(hex.value.trim().toUpperCase());
      load();
    };
    const take = (text, title_, from) => el('button', { textContent: text, title: title_, onclick: () => { put(from()); load(); } });
    const other = () => (run.at.surface === 'screen' ? 'led' : 'screen');

    const rows = SURFACES.map((s) => el('div', { className: `match-row ${s}` }, el('span', { className: 'muted', textContent: NAMES[s] }),
      ...colours.map((i, n) => {
        const b = el('button', { title: `${NAMES[s]}: colour ${i}`, onclick: () => select(s, n) });
        b.style.background = run.swatches[s][n].hex;
        buttons.set(`${s}${n}`, b);
        return b;
      })));
    const last = run.round === ROUNDS - 1;
    this.root.replaceChildren(el('div', { className: 'match-round' },
      el('div', { className: 'head' }, el('h2', { textContent: `Round ${run.round + 1} of ${ROUNDS}` }), run.state),
      el('p', { className: 'muted', textContent: 'Left to right as on Roto: knob screens above, button LEDs below. Click a swatch, then adjust it until it looks like Roto. Leave it if it already does.' }),
      ...rows, title,
      ...sliders.map((s, k) => el('div', { className: 'field' }, el('label', { textContent: SLIDERS[k][0] }), s)),
      el('div', { className: 'pair' }, hex,
        take('Stock', 'The colour in the spec', () => PALETTE[current().i].rgb),
        take('Same as the other', 'The LED\'s colour for a screen, the screen\'s for an LED', () => run.swatches[other()][run.at.n].hex)),
      el('div', { className: 'pair match-go' },
        el('button', { textContent: '‹ Back', disabled: run.round === 0, title: 'Keeps only what you adjusted', onclick: () => this._go(run.round - 1) }),
        el('button', { textContent: 'Skip ›', disabled: last, title: 'Keeps only what you adjusted', onclick: () => this._go(run.round + 1) }),
        el('button', { className: 'primary', textContent: last ? 'All match: finish' : 'All match: next round', onclick: () => this._go(run.round + 1, true) }),
        el('button', { textContent: 'Stop here', title: 'Keeps what you adjusted, and gives the setup back', onclick: () => this.close() }))));
    select(run.at.surface, run.at.n);
    this.update();
  }

  _export() {
    const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(looks, null, 2)], { type: 'application/json' })), download: 'roto-colours.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
}
