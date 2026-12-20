import { cmd, RC_NOT_SET } from './protocol.js';
import { RotoError } from './link.js';
import { SETUP_COUNT, CONTROL_COUNT, emptySetup } from './model.js';

function checkIndex(v, count, what) {
  if (!Number.isInteger(v) || v < 0 || v >= count) throw new RangeError(`${what} ${v} isn't 0–${count - 1}`);
}

/** A write that stopped part way. applied: Roto took them · refused · uncertain: in flight when it stopped · unsent. */
export class WriteFailed extends Error {
  constructor(si, cause, { applied, refused, uncertain, unsent }) {
    super(`writing setup ${si + 1} stopped: ${cause.message}`);
    Object.assign(this, { name: 'WriteFailed', cause, applied, refused, uncertain, unsent });
  }
}

/** Best effort: ends a config session that may be open. RotoLink sends it once the line is quiet. */
const endQuietly = (link) => link.request(cmd.endConfig()).catch(() => {});

export async function readInfo(link) {
  return link.exclusive(async () => {
    const firmware = await link.request(cmd.getFirmware());
    const { mode, page } = await link.request(cmd.getMode());
    const current = await link.request(cmd.getCurrentSetup());
    return { firmware, mode, page, current: current.index };
  });
}

/** Where Roto is now: { current, mode, page } (GET CURRENT SETUP, GET MODE). */
export async function readWhere(link) {
  return link.exclusive(async () => {
    const current = await link.request(cmd.getCurrentSetup());
    const { mode, page } = await link.request(cmd.getMode());
    return { current: current.index, mode, page };
  });
}

export async function readSetupNames(link) {
  return link.exclusive(async () => {
    const names = [];
    for (let si = 0; si < SETUP_COUNT; si++) names.push((await link.request(cmd.getSetup(si))).name);
    return names;
  });
}

/**
 * Every control of one setup. Roto answers an unused control with RC_NOT_SET: null here. Other errors throw.
 * name: the setup's name if already known (from readSetupNames); otherwise it's read from Roto.
 */
export async function readSetup(link, si, name) {
  checkIndex(si, SETUP_COUNT, 'setup index');
  return link.exclusive(async () => {
    name ??= (await link.request(cmd.getSetup(si))).name;
    const setup = { ...emptySetup(si), name };
    for (const [kind, get] of [['knobs', cmd.getKnob], ['buttons', cmd.getButton]]) {
      for (let ci = 0; ci < CONTROL_COUNT; ci++) {
        try {
          setup[kind][ci] = await link.request(get(si, ci));
        } catch (e) {
          if (!(e instanceof RotoError) || e.rc !== RC_NOT_SET) throw e;
        }
      }
    }
    return setup;
  });
}

/**
 * Writes to one setup inside one config session.
 * changes: [{ kind: 'knobs' | 'buttons', index, control }] (control null = clear it). name: a new setup name.
 * onDone(what, error): after each one; what = the change or { name }, error = Roto's refusal or null.
 * stop(): asked after each one; true = send no more now (the session is ended as usual, the rest is left unsent).
 * Returns what Roto refused ([{ ...change, error }]). Throws WriteFailed once START has been answered and something then
 * fails (progress inside). Throws the error itself if START fails (nothing was written).
 */
export async function writeSetup(link, si, { changes = [], name, onDone = () => {}, stop = () => false } = {}) {
  // Every frame is built first: a bad value, index or kind throws here, before Roto is touched.
  checkIndex(si, SETUP_COUNT, 'setup index');
  const jobs = changes.map((change) => ({ command: changeCommand(si, change), what: change }));
  if (name !== undefined) jobs.unshift({ command: cmd.setSetupName(si, name), what: { name } });
  if (!jobs.length) return [];
  return link.exclusive(async () => {
    try {
      await link.request(cmd.startConfig());
    } catch (e) {
      if (!(e instanceof RotoError)) await endQuietly(link);   // START may have reached Roto
      throw e;   // nothing was written
    }
    const applied = [];
    const refused = [];
    for (let i = 0; i < jobs.length; i++) {
      const { command, what } = jobs[i];
      try {
        await link.request(command);
        applied.push(what);
        onDone(what, null);
      } catch (e) {
        if (!(e instanceof RotoError)) {
          await endQuietly(link);
          throw new WriteFailed(si, e, { applied, refused, uncertain: what, unsent: jobs.slice(i + 1).map((j) => j.what) });
        }
        refused.push({ ...what, error: e });
        onDone(what, e);
      }
      if (stop()) break;
    }
    try {
      await link.request(cmd.endConfig());
    } catch (e) {
      if (!(e instanceof RotoError)) await endQuietly(link);   // that END may not have reached Roto
      throw new WriteFailed(si, e, { applied, refused, uncertain: null, unsent: [] });
    }
    return refused;
  });
}

/** Roto shows setup si (SET SETUP). */
export function selectSetup(link, si) {
  checkIndex(si, SETUP_COUNT, 'setup index');
  return link.exclusive(() => link.request(cmd.setSetup(si)));
}

/** Roto shows page 0–3 (SET MODE; mode as GET MODE gave it: 0 = MIDI). */
export function selectPage(link, mode, page) {
  const command = cmd.setMode(mode, page);   // throws on a bad page before anything is queued
  return link.exclusive(() => link.request(command));
}

/** The mode and page Roto shows now (GET MODE): { mode, page }. */
export function readMode(link) {
  return link.exclusive(() => link.request(cmd.getMode()));
}

function changeCommand(si, { kind, index, control }) {
  checkIndex(index, CONTROL_COUNT, 'control index');
  if (control === null) return cmd.clearControl(si, kind, index);
  const c = { ...control, controlIndex: index };   // the slot is the truth
  if (kind === 'knobs') return cmd.setKnob(si, c);
  if (kind === 'buttons') return cmd.setButton(si, c);
  throw new TypeError(`unknown control kind "${kind}"`);
}
