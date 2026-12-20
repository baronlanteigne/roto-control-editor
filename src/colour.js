// Colour arithmetic: '#RRGGBB' ↔ OKLab (distances as the eye sees them), OKLCH (schemes) and HSV (sliders). No DOM.

export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export const rgbToHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
export const isHex = (s) => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** OKLab (Björn Ottosson): [L 0–1, a, b]. */
export function hexToLab(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ];
}

/** Back to '#RRGGBB'; what a screen can't show is cut to the nearest channel value. */
export function labToHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return rgbToHex([
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ].map((v) => 255 * fromLinear(Math.max(0, v))));
}

/** How different two OKLab colours look: black to white = 1. */
export const distance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/** OKLab → [L, chroma, hue 0–360], and back. */
export const labToLch = ([L, a, b]) => [L, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360];
export const lchToLab = ([L, c, h]) => [L, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)];

/** [hue 0–360, saturation 0–100, value 0–100], for sliders. */
export function hexToHsv(hex) {
  const [r, g, b] = hexToRgb(hex);
  const top = Math.max(r, g, b);
  const d = top - Math.min(r, g, b);
  let h = 0;
  if (d) h = top === r ? ((g - b) / d + 6) % 6 : top === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, top ? (d / top) * 100 : 0, (top / 255) * 100];
}

export function hsvToHex([h, s, v]) {
  const f = (n) => {
    const k = (n + h / 60) % 6;
    return 255 * (v / 100) * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return rgbToHex([f(5), f(3), f(1)]);
}
