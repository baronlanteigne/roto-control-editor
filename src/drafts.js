// The setups under Files, kept in the browser until they are closed: a reload or a crash loses none of them.

import { parseSetupFile, setupToFile } from './files.js';

const PREFIX = 'roto-file:';

export class Drafts {
  /** storage(): localStorage, or what stands in for it. Asked for at each use: where it's blocked, asking throws. */
  constructor(storage) {
    this.storage = storage;
    this.kept = new Map();   // doc → { key, json } as stored
    this.count = 0;
  }

  /** What was kept, oldest first: [{ key, json, setup, fileName, edited }]. Anything that can't be read is left out. */
  load() {
    const found = [];
    try {
      const storage = this.storage();
      const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((k) => k.startsWith(PREFIX)).sort();
      for (const key of keys) {
        try {
          const json = storage.getItem(key);
          const { fileName, edited, setup } = JSON.parse(json);
          found.push({ key, json, setup: parseSetupFile(JSON.stringify(setup)), fileName: String(fileName), edited: edited === true });
        } catch { /* not one of ours, or from another version: it stays where it is */ }
      }
    } catch { /* storage off: nothing was kept */ }
    return found;
  }

  /** doc was opened from what load() gave: it goes on under the same key. */
  adopt(doc, { key, json }) {
    this.kept.set(doc, { key, json });
  }

  /** Keeps these docs (all those under Files) and forgets the others. False if the browser doesn't keep them all. */
  sync(docs) {
    try {
      const storage = this.storage();
      for (const [doc, { key }] of this.kept) {
        if (docs.includes(doc)) continue;
        storage.removeItem(key);
        this.kept.delete(doc);
      }
      for (const doc of docs) {
        const json = JSON.stringify({ fileName: doc.fileName, edited: doc.edited, setup: JSON.parse(setupToFile(doc.setup)) });
        const before = this.kept.get(doc);
        if (before?.json === json) continue;
        const key = before?.key ?? this._newKey();
        storage.setItem(key, json);
        this.kept.set(doc, { key, json });
      }
      return true;
    } catch {
      return false;   // storage off or full
    }
  }

  /** Sorts by time; the random part keeps two tabs apart. */
  _newKey() {
    const n = String(this.count++).padStart(4, '0');
    return `${PREFIX}${Date.now().toString(36).padStart(9, '0')}-${n}-${Math.random().toString(36).slice(2, 8)}`;
  }
}
