// ROTO-CONTROL Serial API v1.3 (fixes noted). Requests: 5A type sub lenMSB lenLSB data.
// Replies: A5 RC ... with NO length field: each command states its reply length. RC ≠ 00 → 2 bytes.

import { STEP_NAME_COUNT, NAME_BYTES, MAX_STEPS, clampName } from './model.js';

export const REQUEST = 0x5a;
export const REPLY = 0xa5;
export const RC_OK = 0x00;
export const RC_NOT_SET = 0xfd;     // measured: GET of an unused control, or any control of an empty setup
export const RC_BAD_INDEX = 0xfb;   // measured: setup index 64 or more
export const NAME_FIELD = NAME_BYTES + 1;   // on the wire: the name's UTF-8 + NUL
export const CONFIG_REPLY_LENGTH = 31 + STEP_NAME_COUNT * NAME_FIELD;   // 239 (measured)
export const ROTO_MODE = { MIDI: 0, PLUGIN: 1, MIX: 2, RAW_CONTROL: 3 };

/** The reply's echoed setup or control index isn't the one asked for: replies are out of step. */
export class ReplyMismatch extends Error {
  constructor(label) {
    super(`the reply to "${label}" was for another request`);
    this.name = 'ReplyMismatch';
    this.label = label;
  }
}

const utf8 = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');

/** The last check before a value goes on the wire: an integer that fits, or a RangeError. */
function fits(v, max, what) {
  if (!Number.isInteger(v) || v < 0 || v > max) throw new RangeError(`${what} ${v} doesn't fit 0–${max}`);
  return v;
}
const byte = (v, what = 'value') => fits(v, 0xff, what);
export const u16 = (v, what = 'value') => (fits(v, 0xffff, what), [v >> 8, v & 0xff]);
export const readU16 = (b, o) => (b[o] << 8) | b[o + 1];
/** SET MODE / GET MODE carry the page as PI = page << 3 (00, 08, 10, 18). */
export const pageByte = (page) => fits(page, 3, 'page') << 3;
export const pageFromByte = (b) => b >> 3;
const ascii = (b) => String.fromCharCode(...b);

export function frame(type, sub, data = []) {
  const out = new Uint8Array(5 + data.length);
  out.set([REQUEST, type, sub, (data.length >> 8) & 0xff, data.length & 0xff]);
  out.set(data, 5);
  return out;
}

/** UTF-8 of clampName(text), NUL padded to NAME_FIELD bytes. */
export function encodeName(text) {
  const out = new Uint8Array(NAME_FIELD);
  out.set(utf8.encode(clampName(text)));
  return out;
}

export function decodeName(b) {
  const end = b.indexOf(0);
  return utf8Decoder.decode(end < 0 ? b : b.subarray(0, end));
}

/** Replies echo the setup (and control) index at r[2] (and r[3]): the only check that a reply is this request's. */
function checkEcho(label, r, ...indexes) {
  indexes.forEach((index, i) => {
    if (r[2 + i] !== index) throw new ReplyMismatch(label);
  });
}

const setupReply = (r) => ({ index: r[2], name: decodeName(r.subarray(3, 16)) });

function stepNameBytes(control, count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push(...encodeName(control.stepNames?.[i] ?? ''));
  return out;
}

function readStepNames(b, o, count) {
  const names = [];
  for (let i = 0; i < Math.min(count, STEP_NAME_COUNT); i++) {
    names.push(decodeName(b.subarray(o + i * NAME_FIELD, o + (i + 1) * NAME_FIELD)));
  }
  while (names.length < STEP_NAME_COUNT) names.push('');
  return names;
}

// CI CM CC CP NA MN MX CN CS: 24 bytes, the same for knobs and buttons
const head = (c) => [
  byte(c.controlIndex, 'controlIndex'), byte(c.controlMode, 'controlMode'), byte(c.controlChannel, 'controlChannel'),
  byte(c.controlParam, 'controlParam'), ...u16(c.nrpnAddress, 'nrpnAddress'), ...u16(c.minValue, 'minValue'),
  ...u16(c.maxValue, 'maxValue'), ...encodeName(c.controlName), byte(c.colorScheme, 'colorScheme'),
];
const knobTail = (k) => [
  byte(k.hapticMode, 'hapticMode'), byte(k.hapticIndent1, 'hapticIndent1'), byte(k.hapticIndent2, 'hapticIndent2'),
  fits(k.hapticSteps, MAX_STEPS, 'hapticSteps'),
];
const buttonTail = (b) => [
  byte(b.ledOnColor, 'ledOnColor'), byte(b.ledOffColor, 'ledOffColor'), byte(b.hapticMode, 'hapticMode'),
  fits(b.hapticSteps, MAX_STEPS, 'hapticSteps'),
];

export const knobSetData = (si, k) => Uint8Array.from([byte(si), ...head(k), ...knobTail(k), ...stepNameBytes(k, k.hapticSteps)]);
export const buttonSetData = (si, b) => Uint8Array.from([byte(si), ...head(b), ...buttonTail(b), ...stepNameBytes(b, b.hapticSteps)]);
export const knobReply = (si, k) => Uint8Array.from([REPLY, RC_OK, si, ...head(k), ...knobTail(k), ...stepNameBytes(k, STEP_NAME_COUNT)]);
export const buttonReply = (si, b) => Uint8Array.from([REPLY, RC_OK, si, ...head(b), ...buttonTail(b), ...stepNameBytes(b, STEP_NAME_COUNT)]);

const readHead = (b, o) => ({
  controlIndex: b[o + 1], controlMode: b[o + 2], controlChannel: b[o + 3], controlParam: b[o + 4],
  nrpnAddress: readU16(b, o + 5), minValue: readU16(b, o + 7), maxValue: readU16(b, o + 9),
  controlName: decodeName(b.subarray(o + 11, o + 24)), colorScheme: b[o + 24],
});

/** Knob fields from bytes, o = offset of SI. Returns { setupIndex, control } with keys in file order. */
export function readKnob(b, o, nameCount) {
  const control = {
    ...readHead(b, o),
    hapticMode: b[o + 25], hapticIndent1: b[o + 26], hapticIndent2: b[o + 27], hapticSteps: b[o + 28],
    stepNames: readStepNames(b, o + 29, nameCount),
  };
  return { setupIndex: b[o], control };
}

export function readButton(b, o, nameCount) {
  const control = {
    ...readHead(b, o),
    ledOnColor: b[o + 25], ledOffColor: b[o + 26], hapticMode: b[o + 27], hapticSteps: b[o + 28],
    stepNames: readStepNames(b, o + 29, nameCount),
  };
  return { setupIndex: b[o], control };
}

const CONTROL_TYPE = { knobs: 0x00, buttons: 0x01 };

function controlType(kind) {
  if (!(kind in CONTROL_TYPE)) throw new TypeError(`unknown control kind "${kind}"`);
  return CONTROL_TYPE[kind];
}

/**
 * Each command: { label (for people), tx (bytes), replyLength, decode?(reply), slow? }.
 * slow: a config write, which can take Roto 0.6–0.9 s (a control with step names, set or cleared: measured 2026-12-18).
 */
export const cmd = {
  getFirmware: () => ({
    label: 'get firmware', tx: frame(0x01, 0x01), replyLength: 12,
    decode: (r) => ({ version: `${r[2]}.${r[3]}.${r[4]}`, git: ascii(r.subarray(5, 12)) }),
  }),
  getMode: () => ({
    label: 'get mode', tx: frame(0x01, 0x02), replyLength: 4,
    decode: (r) => {   // no echo to check: a mode or page Roto can't send means the replies are out of step
      if (r[2] > ROTO_MODE.RAW_CONTROL || (r[3] & 0x07) || r[3] > 0x18) throw new ReplyMismatch('get mode');
      return { mode: r[2], page: pageFromByte(r[3]) };
    },
  }),
  setMode: (mode, page) => ({ label: `set mode ${mode}, page ${page + 1}`, tx: frame(0x01, 0x03, [byte(mode, 'mode'), pageByte(page)]), replyLength: 2 }),
  startConfig: () => ({ label: 'start config update', tx: frame(0x01, 0x04), replyLength: 2 }),
  endConfig: () => ({ label: 'end config update', tx: frame(0x01, 0x05), replyLength: 2 }),
  getCurrentSetup: () => ({ label: 'get current setup', tx: frame(0x02, 0x01), replyLength: 16, decode: setupReply }),
  getSetup: (si) => {
    const label = `get setup ${si + 1}`;
    return { label, tx: frame(0x02, 0x02, [byte(si)]), replyLength: 16, decode: (r) => (checkEcho(label, r, si), setupReply(r)) };
  },
  setSetup: (si) => ({ label: `set setup ${si + 1}`, tx: frame(0x02, 0x03, [byte(si)]), replyLength: 2 }),
  setSetupName: (si, name) => ({ label: `name setup ${si + 1}`, tx: frame(0x02, 0x04, [byte(si), ...encodeName(name)]), replyLength: 2 }),
  clearControl: (si, kind, ci) => ({
    label: `clear ${kind === 'knobs' ? 'knob' : 'button'} ${ci + 1} of setup ${si + 1}`,
    tx: frame(0x02, 0x09, [byte(si), controlType(kind), byte(ci)]), replyLength: 2, slow: true,
  }),
  clearSetup: (si) => ({ label: `clear setup ${si + 1}`, tx: frame(0x02, 0x0a, [byte(si)]), replyLength: 2, slow: true }),
  getKnob: (si, ci) => {
    const label = `get knob ${ci + 1} of setup ${si + 1}`;
    return {
      label, tx: frame(0x02, 0x05, [byte(si), byte(ci)]), replyLength: CONFIG_REPLY_LENGTH,
      decode: (r) => (checkEcho(label, r, si, ci), readKnob(r, 2, STEP_NAME_COUNT).control),
    };
  },
  getButton: (si, ci) => {
    const label = `get button ${ci + 1} of setup ${si + 1}`;
    return {
      label, tx: frame(0x02, 0x06, [byte(si), byte(ci)]), replyLength: CONFIG_REPLY_LENGTH,
      decode: (r) => (checkEcho(label, r, si, ci), readButton(r, 2, STEP_NAME_COUNT).control),
    };
  },
  setKnob: (si, k) => ({ label: `set knob ${k.controlIndex + 1} of setup ${si + 1}`, tx: frame(0x02, 0x07, knobSetData(si, k)), replyLength: 2, slow: true }),
  setButton: (si, b) => ({ label: `set button ${b.controlIndex + 1} of setup ${si + 1}`, tx: frame(0x02, 0x08, buttonSetData(si, b)), replyLength: 2, slow: true }),
};

/** Messages Roto sends on its own: (type << 8 | sub) → data length. Spec v1.3; SET SETUP measured. */
const ROTO_MESSAGES = new Map([
  [0x0103, 2],    // SET MODE
  [0x0203, 1],    // SET SETUP
  [0x020b, 3],    // MIDI CONTROL LEARNED
  [0x0305, 8],    // SET PLUGIN
  [0x030e, 10],   // PLUGIN CONTROL LEARNED
]);

/** One of Roto's own messages (a parser 'message' event) → what it says. */
export function decodeMessage({ type, sub, data }) {
  const key = (type << 8) | sub;
  if (key === 0x0203) return { kind: 'setup', setup: data[0] };                          // SEL picked a setup
  if (key === 0x0103) return { kind: 'mode', mode: data[0], page: pageFromByte(data[1]) };   // the arrows changed the page
  return { kind: 'other', type, sub, data };
}

const MESSAGE_TYPES = new Set([...ROTO_MESSAGES.keys()].map((key) => key >> 8));

/** A message from Roto at buf[0] (a 5A): its full length, 0 while more bytes are needed, -1 if it can't be one. */
function messageLength(buf) {
  if (buf.length < 2) return 0;
  if (!MESSAGE_TYPES.has(buf[1])) return -1;
  if (buf.length < 3) return 0;
  const dataLength = ROTO_MESSAGES.get((buf[1] << 8) | buf[2]);
  if (dataLength === undefined) return -1;
  if (buf.length < 4) return 0;
  if (buf[3] !== dataLength >> 8) return -1;
  if (buf.length < 5) return 0;
  return buf[4] === (dataLength & 0xff) ? 5 + dataLength : -1;
}

/**
 * Splits incoming bytes into { kind: 'reply', bytes } | { kind: 'message', type, sub, data } | { kind: 'junk', bytes }.
 * Set parser.expect to the reply length of the request in flight (0 = none); it goes back to 0 after the reply.
 */
export class StreamParser {
  constructor() {
    this.buf = [];
    this.expect = 0;
  }

  reset() {
    this.buf = [];
    this.expect = 0;
  }

  push(chunk) {
    const buf = this.buf;
    for (const x of chunk) buf.push(x);
    const events = [];
    while (buf.length) {
      if (buf[0] === REPLY) {
        if (!this.expect) {   // a reply nobody waits for: its length is unknowable, drop it all
          events.push({ kind: 'junk', bytes: Uint8Array.from(buf.splice(0)) });
          break;
        }
        if (buf.length < 2) break;
        const len = buf[1] === RC_OK ? this.expect : 2;
        if (buf.length < len) break;
        this.expect = 0;
        events.push({ kind: 'reply', bytes: Uint8Array.from(buf.splice(0, len)) });
      } else if (buf[0] === REQUEST) {
        const len = messageLength(buf);
        if (len === 0 || buf.length < len) break;
        if (len < 0) {
          events.push({ kind: 'junk', bytes: Uint8Array.from(buf.splice(0, 1)) });
          continue;
        }
        const f = buf.splice(0, len);
        events.push({ kind: 'message', type: f[1], sub: f[2], data: Uint8Array.from(f.slice(5)) });
      } else {
        events.push({ kind: 'junk', bytes: Uint8Array.from(buf.splice(0, 1)) });
      }
    }
    return events;
  }
}
