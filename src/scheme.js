// Colour schemes over the selected controls: a gradient, a harmony or a palette, each colour snapped to the palette entry
// that looks nearest on Roto. After compagnon's colour schemes; mixed in OKLCH. No DOM.

import { PAGE_SIZE } from './model.js';
import { hexToLab, labToLch, lchToLab } from './colour.js';
import { setField } from './fields.js';
import { rowOf, colOf } from './selection.js';
import { surfaceOf } from './looks.js';

export const HARMONIES = [   // hue offsets from the base
  ['Complementary', [0, 180]],
  ['Split complementary', [0, 150, 210]],
  ['Triadic', [0, 120, 240]],
  ['Square', [0, 90, 180, 270]],
  ['Analogous', [-30, 0, 30]],
];

/** [name, blended at first (a colour map), colours]. From compagnon: ColorBrewer, matplotlib, CSS frameworks, editor themes. */
export const LIBRARY = [
  ['Spectral (ColorBrewer)', true, '9e0142 d53e4f f46d43 fdae61 fee08b e6f598 abdda4 66c2a5 3288bd 5e4fa2'],
  ['Turbo', true, '30123b 4145ab 4675ed 39a2fc 1bcfd4 24eca6 61fc6c a4fc3b d1e834 f3c63a fe9b2d f36315 d93806 b11901 7a0403'],
  ['Viridis', true, '440154 482878 3e4989 31688e 26828e 1f9e89 35b779 6ece58 b5de2b fde725'],
  ['Plasma', true, '0d0887 46039f 7201a8 9c179e bd3786 d8576b ed7953 fb9f3a fdca26 f0f921'],
  ['Set1 (ColorBrewer)', false, 'e41a1c 377eb8 4daf4a 984ea3 ff7f00 ffff33 a65628 f781bf'],
  ['Paired (ColorBrewer)', false, 'a6cee3 1f78b4 b2df8a 33a02c fb9a99 e31a1c fdbf6f ff7f00 cab2d6 6a3d9a ffff99 b15928'],
  ['Tailwind 500', false, 'ef4444 f97316 f59e0b eab308 84cc16 22c55e 10b981 14b8a6 06b6d4 0ea5e9 3b82f6 6366f1 8b5cf6 a855f7 d946ef ec4899'],
  ['Material 500', false, 'f44336 e91e63 9c27b0 673ab7 3f51b5 2196f3 03a9f4 00bcd4 009688 4caf50 8bc34a cddc39 ffeb3b ffc107 ff9800 ff5722'],
  ['Flat UI', false, '1abc9c 2ecc71 3498db 9b59b6 f1c40f e67e22 e74c3c'],
  ['Solarized', false, 'b58900 cb4b16 dc322f d33682 6c71c4 268bd2 2aa198 859900'],
  ['Nord', false, 'bf616a d08770 ebcb8b a3be8c b48ead 8fbcbb 88c0d0 81a1c1 5e81ac'],
  ['Dracula', false, 'ff5555 ffb86c f1fa8c 50fa7b 8be9fd bd93f9 ff79c6'],
  ['Gruvbox', false, 'fb4934 fe8019 fabd2f b8bb26 8ec07c 83a598 d3869b'],
  ['Catppuccin (pastel)', false, 'f38ba8 eba0ac fab387 f9e2af a6e3a1 94e2d5 89dceb 74c7ec 89b4fa b4befe cba6f7 f5c2e7'],
].map(([name, blend, colours]) => [name, blend, colours.split(' ').map((c) => `#${c.toUpperCase()}`)]);

/** How the colours run over the grid: controls with the same key get the same colour. */
export const SPREADS = [
  ['Knob and button together', (s) => s.index],
  ['Row by row', (s) => rowOf(s) * PAGE_SIZE + colOf(s)],
  ['One per column', colOf],
  ['One per row', rowOf],
  ['One per page', (s) => Math.floor(s.index / PAGE_SIZE)],
];

const GREY = 0.02;   // under this chroma, a colour has no hue of its own
const lch = (hex) => labToLch(hexToLab(hex));

function mixHue(a, b, f, long) {
  let d = ((((b - a) % 360) + 540) % 360) - 180;   // the short way, -180 to 180
  if (long) d += d > 0 ? -360 : 360;
  return a + d * f;
}

/** The colour at t (0–1) along stops ([L, chroma, hue]). */
function along(stops, t, long) {
  if (stops.length === 1) return stops[0];
  const x = t * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;
  const [p, q] = [stops[i], stops[i + 1]];
  const [from, to] = [p[1] < GREY ? q[2] : p[2], q[1] < GREY ? p[2] : q[2]];   // a grey takes the other's hue
  return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, mixHue(from, to, f, long)];
}

/** o → { stops, blend, long }. */
function stopsOf(o) {
  if (o.type === 'gradient') return { stops: [lch(o.from), lch(o.to)], blend: true, long: o.long };
  if (o.type === 'harmony') {
    const [L, c, h] = lch(o.base);
    return { stops: HARMONIES[o.harmony][1].map((d) => [L, c, h + d]), blend: o.blend, long: false };
  }
  return { stops: LIBRARY[o.palette][2].map(lch), blend: o.blend, long: false };
}

/**
 * o: { type: 'gradient' (from, to, long) | 'harmony' (base, harmony) | 'palette' (palette), blend, spread, reverse }.
 * items: controls in use (usedIn); those without the field (a knob has no LED) are left out.
 * → [{ kind, index, colour (palette index), control }].
 */
export function scheme(items, field, o, looks) {
  const mine = items.filter(({ control }) => field in control);
  const key = SPREADS[o.spread][1];
  const keys = [...new Set(mine.map(key))].sort((a, b) => a - b);
  const { stops, blend, long } = stopsOf(o);
  const colours = keys.map((_, i) => {
    const n = o.reverse ? keys.length - 1 - i : i;
    const at = blend ? along(stops, keys.length > 1 ? n / (keys.length - 1) : 0, long) : stops[n % stops.length];
    return looks.nearest(surfaceOf(field), lchToLab(at));
  });
  return mine.map(({ kind, index, control }) => {
    const colour = colours[keys.indexOf(key({ kind, index }))];
    return { kind, index, colour, control: setField(kind, control, field, colour) };
  });
}
