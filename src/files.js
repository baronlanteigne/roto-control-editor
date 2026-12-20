import { CONTROL_COUNT, SETUP_COUNT, emptySetup, defaultSetupName } from './model.js';
import { checkControl } from './fields.js';

export class SetupFileError extends Error {
  /** code: 'plugin' (a PLUGIN setup: not supported yet) or 'invalid'. */
  constructor(message, code = 'invalid') {
    super(message);
    this.name = 'SetupFileError';
    this.code = code;
  }
}

const TOP_KEYS = ['version', 'type', 'name', 'index', 'knobs', 'buttons'];
const KINDS = ['knobs', 'buttons'];

/** A ROTO-SETUP MIDI setup file → setup. Throws SetupFileError with a message for people. */
export function parseSetupFile(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch (e) {
    throw new SetupFileError(`not JSON: ${e.message}`);
  }
  if (!j || typeof j !== 'object' || !Array.isArray(j.knobs) || !Array.isArray(j.buttons)) {
    throw new SetupFileError('not a ROTO-CONTROL setup file');
  }
  if (j.type === 'PLUGIN') throw new SetupFileError('PLUGIN setups come in a later version', 'plugin');
  if (j.type !== 'MIDI') throw new SetupFileError(`unknown setup type "${j.type}"`);
  if (j.version !== 1) throw new SetupFileError(`unsupported file version ${j.version}`);

  if (!Number.isInteger(j.index) || j.index < 0 || j.index >= SETUP_COUNT) {
    throw new SetupFileError(`bad setup index ${JSON.stringify(j.index)}`);
  }
  if (typeof j.name !== 'string') throw new SetupFileError('setup has no name');

  const setup = emptySetup(j.index);
  setup.name = j.name;
  setup.extra = Object.fromEntries(Object.entries(j).filter(([key]) => !TOP_KEYS.includes(key)));
  for (const kind of KINDS) {
    for (const control of j[kind]) {
      const i = control?.controlIndex;
      if (!Number.isInteger(i) || i < 0 || i >= CONTROL_COUNT) throw new SetupFileError(`${kind}: bad controlIndex ${i}`);
      if (setup[kind][i]) throw new SetupFileError(`${kind}: controlIndex ${i} appears twice`);
      setup[kind][i] = control;
      const problems = checkControl(kind, control);
      if (problems.length) {
        const more = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
        throw new SetupFileError(`${kind === 'knobs' ? 'knob' : 'button'} ${i + 1}: ${problems[0]}${more}`);
      }
    }
  }
  return setup;
}

/**
 * setup → file text exactly as ROTO-SETUP writes it. Each control's controlIndex comes from its slot.
 * Unknown top-level keys are kept, written after the known ones.
 */
export function setupToFile(setup) {
  const out = { version: 1, type: 'MIDI', name: setup.name, index: setup.index };
  for (const kind of KINDS) out[kind] = setup[kind].flatMap((c, i) => (c ? [{ ...c, controlIndex: i }] : []));
  return JSON.stringify({ ...out, ...setup.extra }, null, 4);
}

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;   // reserved with any extension too

/** Export All's folder, named as ROTO-SETUP names it: "ROTO-CONTROL 2026-12-16 10.45.50" (local time). */
export function exportName(date) {
  const two = (n) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return `ROTO-CONTROL ${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join('.')}`;
}

/**
 * Export All's files: [{ name, text }], in folder/MIDI. Setups with no control and no name of their own are left out (as
 * ROTO-SETUP does). Two that would get the same file name (Windows and macOS ignore case) get their number added.
 */
export function exportFiles(setups, folder) {
  const used = setups.filter((s) => s.name !== defaultSetupName(s.index) || KINDS.some((kind) => s[kind].some(Boolean)));
  const count = new Map();
  const key = (s) => fileNameFor(s).toLowerCase();
  for (const s of used) count.set(key(s), (count.get(key(s)) ?? 0) + 1);
  return used.map((s) => {
    const name = fileNameFor(s);
    const own = count.get(key(s)) === 1 ? name : name.replace(/\.json$/, ` (setup ${s.index + 1}).json`);
    return { name: `${folder}/MIDI/${own}`, text: setupToFile(s) };
  });
}

/** The file name to save a setup under: its name, made safe for Windows, macOS and Linux. */
export function fileNameFor(setup) {
  let safe = setup.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  if (WINDOWS_DEVICE.test(safe)) safe = `_${safe}`;
  return `${safe || defaultSetupName(setup.index)}.json`;
}
