// A ZIP file, stored without compression: all Export All needs, with no library.

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Numbers as little-endian bytes: [value, size in bytes] … */
const le = (...fields) => fields.flatMap(([v, size]) => Array.from({ length: size }, (_, i) => (v >>> (8 * i)) & 0xff));

/** files: [{ name, text }] (name with / between folders) → the ZIP's bytes. date: each file's, as local time. */
export function zip(files, date = new Date()) {
  const utf8 = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const parts = [];
  const directory = [];
  let at = 0;
  const add = (list, ...chunks) => { for (const c of chunks) list.push(Uint8Array.from(c)); };
  for (const { name, text } of files) {
    const path = utf8.encode(name);
    const data = utf8.encode(text);
    // version needed 2.0, flag: names are UTF-8, method 0 (stored), time, day, CRC, size twice, name length, no extra field
    const entry = le([20, 2], [0x0800, 2], [0, 2], [time, 2], [day, 2], [crc32(data), 4], [data.length, 4], [data.length, 4], [path.length, 2], [0, 2]);
    add(directory, le([0x02014b50, 4], [20, 2]), entry, le([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), path);
    add(parts, le([0x04034b50, 4]), entry, path, data);
    at += 4 + entry.length + path.length + data.length;
  }
  const size = directory.reduce((n, c) => n + c.length, 0);
  const end = le([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]);
  const out = new Uint8Array(at + size + end.length);
  let i = 0;
  for (const c of [...parts, ...directory, end]) {
    out.set(c, i);
    i += c.length;
  }
  return out;
}
