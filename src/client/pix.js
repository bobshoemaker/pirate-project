/**
 * The game's hand-painted pixel style, shared by the opening chart and the
 * HUD: the chart-maker's palette, a little noise, and a buffer of pixels with
 * the few drawing tools an old chart needs.
 */

export const C = {
  paperHi: [238, 224, 182], paper: [228, 208, 156], paperLo: [210, 184, 128], edge: [186, 150, 92], burn: [140, 99, 55],
  land: [222, 199, 142], landLo: [205, 177, 118],
  ink: [56, 38, 22], faded: [128, 96, 62], red: [166, 48, 30], seaWash: [196, 204, 168],
  hull: [122, 74, 42], serpent: [118, 140, 104], serpentLo: [86, 106, 78], green: [52, 112, 60],
  crown: [190, 52, 38], pirate: [40, 30, 24], none: [214, 160, 60],
};

export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

export const hash = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const vnoise = (x, y, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
export const fbm = (x, y, s, o = 4) => {
  let a = 0.5, t = 0;
  for (let i = 0; i < o; i++) { t += a * vnoise(x, y, s + i * 17); x = x * 2.03 + 5.1; y = y * 2.03 + 1.7; a *= 0.5; }
  return t;
};

/** A buffer of pixels to paint into, with the few drawing tools an old chart needs. */
export class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.img = new ImageData(w, h); this.d = this.img.data; }
  plot(x, y, c, a = 1) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4, d = this.d;
    if (a >= 1) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; return; }
    d[i] += (c[0] - d[i]) * a; d[i + 1] += (c[1] - d[i + 1]) * a; d[i + 2] += (c[2] - d[i + 2]) * a; d[i + 3] = Math.max(d[i + 3], 255 * a);
  }
  line(x0, y0, x1, y1, c, a = 1, keep = null) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    for (;;) {
      if (!keep || keep(x0, y0)) this.plot(x0, y0, c, a);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  tri(ax, ay, bx, by, cx, cy, c) {
    const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx));
    const y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy));
    const ed = (px, py, qx, qy, x, y) => (qx - px) * (y - py) - (qy - py) * (x - px);
    const area = ed(ax, ay, bx, by, cx, cy);
    if (!area) return;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ed(bx, by, cx, cy, px, py) / area, w1 = ed(cx, cy, ax, ay, px, py) / area, w2 = ed(ax, ay, bx, by, px, py) / area;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) this.plot(x, y, c);
    }
  }
  ring(cx, cy, r, c, a = 1) {
    for (let i = 0, n = Math.ceil(r * 7); i < n; i++) { const t = i / n * Math.PI * 2; this.plot(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r), c, a); }
  }
  disc(cx, cy, r, c) {
    for (let y = -Math.ceil(r); y <= r; y++) for (let x = -Math.ceil(r); x <= r; x++) if (x * x + y * y <= r * r) this.plot(cx + x, cy + y, c);
  }
  /** A little picture, a character per pixel, coloured by `cols` (unknown characters are left clear). */
  sprite(rows, x, y, flip = false, k = 1, cols = {}) {
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const c = cols[row[flip ? row.length - 1 - i : i]];
        if (c) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) this.plot(x + i * k + a, y + j * k + b, c);
      }
    });
  }
}

/** Text as hard pixels, in the game's pixel font, with a knocked-out halo so it reads over the linework. */
const scratch = document.createElement('canvas');
export function measure(str, size, spacing) {
  const g = scratch.getContext('2d');
  g.font = `${size}px Silkscreen, monospace`;
  return Math.ceil(g.measureText(str).width + spacing * Math.max(0, str.length - 1));
}
export function text(pix, str, x, y, { size = 8, col = C.ink, align = 'center', halo = C.paperHi, spacing = 0 } = {}) {
  const w = measure(str, size, spacing) + 4, h = size + 6;
  scratch.width = w; scratch.height = h;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  g.font = `${size}px Silkscreen, monospace`;
  g.textBaseline = 'top';
  g.fillStyle = '#000';
  if (spacing) { let cx = 2; for (const ch of str) { g.fillText(ch, cx, 2); cx += g.measureText(ch).width + spacing; } } else g.fillText(str, 2, 2);
  const a = g.getImageData(0, 0, w, h).data;
  const x0 = Math.round(align === 'center' ? x - (w - 4) / 2 : align === 'right' ? x - (w - 4) : x) - 2, y0 = Math.round(y - size / 2) - 2;
  const on = (i, j) => i >= 0 && j >= 0 && i < w && j < h && a[(j * w + i) * 4 + 3] > 110;
  if (halo) for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!on(i, j) && (on(i - 1, j) || on(i + 1, j) || on(i, j - 1) || on(i, j + 1))) pix.plot(x0 + i, y0 + j, halo);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (on(i, j)) pix.plot(x0 + i, y0 + j, col);
  return { x: x0 + 1, y: y0 + 1, w: w - 2, h: h - 2 };
}
