// A simulated ROTO-CONTROL: the transport interface (write, onData) over an in-memory device.

import {
  frame, encodeName, decodeName, readKnob, readButton, knobReply, buttonReply, REQUEST, REPLY, RC_OK, RC_NOT_SET, RC_BAD_INDEX,
  pageByte, pageFromByte,
} from './protocol.js';
import { SETUP_COUNT, CONTROL_COUNT, emptySetup } from './model.js';
import { sampleSetup } from './sample.js';

// Measured on the device: RC_NOT_SET (unused control), RC_BAD_INDEX (GET of setup 65), SET SETUP sent when SEL picks
// a setup, SET MODE sent when the arrows change the page, zero bytes between requests ignored, and (fragile) a request whose
// 5-byte header arrives in two writes misread: FB, or the answer for another setup. Guessed: RC_REFUSED and every other refusal below, and that CLEAR MIDI
// SETUP keeps the name.
const RC_REFUSED = 0x01;

const SET_LENGTH = (steps) => 29 + 13 * steps;   // SET KNOB / SWITCH data: fields + one name per step

export class FakeRoto {
  /**
   * silent: never answers (timeout tests).
   * fault(key, data): per request; key = type << 8 | sub. Return an error code to refuse it, 'silent' to not answer.
   * fragile: like the real Roto, answer FB to a write that starts a request but holds less than its 5-byte header.
   * latencyMs: how long each reply takes, a number or (key, data) => ms (late-reply tests).
   */
  constructor({ silent = false, fault = null, fragile = false, withSample = false, firmware = [4, 0, 0], git = 'demo000', latencyMs = 0 } = {}) {
    this.silent = silent;
    this.fault = fault;
    this.fragile = fragile;
    this.latencyMs = latencyMs;
    this.delay = 0;
    this.firmware = firmware;
    this.git = git;
    this.setups = Array.from({ length: SETUP_COUNT }, (_, i) => emptySetup(i));
    this.current = 0;
    this.mode = 0;
    this.page = 0;
    this.session = false;
    this.rx = [];
    this.listener = () => {};
    this.log = [];   // every request frame received
    if (withSample) this.loadSetup(sampleSetup());
  }

  loadSetup(setup) {
    this.setups[setup.index] = structuredClone({ ...setup, extra: {} });
  }

  // transport interface
  onData(fn) {
    this.listener = fn;
  }

  write(bytes) {
    if (this.fragile && this.rx.length === 0 && bytes[0] === REQUEST && bytes.length < 5) return this._err(RC_BAD_INDEX);
    for (const x of bytes) this.rx.push(x);
    this._drain();
  }

  // what a person does on the device
  selectSetup(si) {
    this.current = si;
    this._send(frame(0x02, 0x03, [si]));
  }

  selectPage(page) {
    this.page = page;
    this._send(frame(0x01, 0x03, [this.mode, pageByte(page)]));   // measured (after a GET FW): SET MODE, PI = page << 3
  }

  _send(bytes) {
    if (this.silent) return;
    const delay = this.delay;
    setTimeout(() => this.listener(Uint8Array.from(bytes)), delay);
  }

  _ok(...data) { this._send([REPLY, RC_OK, ...data]); }

  _err(rc = RC_REFUSED) { this._send([REPLY, rc]); }

  _drain() {
    while (this.rx.length >= 5) {
      if (this.rx[0] !== REQUEST) { this.rx.shift(); continue; }
      const len = 5 + ((this.rx[3] << 8) | this.rx[4]);
      if (this.rx.length < len) return;
      const f = Uint8Array.from(this.rx.splice(0, len));
      this.log.push(f);
      this._handle((f[1] << 8) | f[2], f.subarray(5));
    }
  }

  _handle(key, d) {
    this.delay = typeof this.latencyMs === 'function' ? this.latencyMs(key, d) : this.latencyMs;
    try {
      this._answer(key, d);
    } finally {
      this.delay = 0;   // messages (selectSetup, selectPage) go out at once
    }
  }

  _answer(key, d) {
    const fault = this.fault?.(key, d);
    if (fault === 'silent') return;
    if (fault != null) return this._err(fault);   // undefined or null: no fault
    const s = this.setups[d[0]];
    const writable = this.session && s;
    switch (key) {
      case 0x0101: return this._ok(...this.firmware, ...[...this.git].map((c) => c.charCodeAt(0)));
      case 0x0102: return this._ok(this.mode, pageByte(this.page));
      case 0x0103: this.mode = d[0]; this.page = pageFromByte(d[1]); return this._ok();
      case 0x0104: this.session = true; return this._ok();
      case 0x0105: this.session = false; return this._ok();
      case 0x0201: return this._ok(this.current, ...encodeName(this.setups[this.current].name));
      case 0x0202: return s ? this._ok(d[0], ...encodeName(s.name)) : this._err(RC_BAD_INDEX);
      case 0x0203: if (!s) return this._err(RC_BAD_INDEX); this.current = d[0]; return this._ok();
      case 0x0204: if (!writable) return this._err(); s.name = decodeName(d.subarray(1, 14)); return this._ok();
      case 0x0205: case 0x0206: {
        const c = s?.[key === 0x0205 ? 'knobs' : 'buttons'][d[1]];
        if (c === undefined) return this._err(RC_BAD_INDEX);
        if (c === null) return this._err(RC_NOT_SET);
        return this._send((key === 0x0205 ? knobReply : buttonReply)(d[0], c));
      }
      case 0x0207: {
        const { control } = readKnob(d, 0, d[28]);
        if (!writable || control.controlIndex >= CONTROL_COUNT || d.length !== SET_LENGTH(d[28])) return this._err();
        s.knobs[control.controlIndex] = control;
        return this._ok();
      }
      case 0x0208: {
        const { control } = readButton(d, 0, d[28]);
        if (!writable || control.controlIndex >= CONTROL_COUNT || d.length !== SET_LENGTH(d[28])) return this._err();
        s.buttons[control.controlIndex] = control;
        return this._ok();
      }
      case 0x0209: if (!writable || d[2] >= CONTROL_COUNT) return this._err(); s[d[1] === 0 ? 'knobs' : 'buttons'][d[2]] = null; return this._ok();
      case 0x020a: if (!writable) return this._err(); this.setups[d[0]] = { ...emptySetup(d[0]), name: s.name }; return this._ok();
      default: return this._err();
    }
  }
}
