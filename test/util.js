/** bytes → "5a 01 01 00 00" */
export const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join(' ');
/** "5a 01 01 00 00" → bytes */
export const bytes = (h) => Uint8Array.from(h.split(' ').map((x) => parseInt(x, 16)));
