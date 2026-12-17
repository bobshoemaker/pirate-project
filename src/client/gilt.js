/**
 * Gilded frames, painted pixel by pixel in the style of the HUD (src/client/hudart.js)
 * and shown at two screen pixels to the art pixel, like the gilt frames round
 * the paintings of the period:
 *
 *   - `paintGilt(canvas, w, h)`: the grand frame, for a big sheet (the inventory,
 *     the chart). A thick moulding: a rounded outer torus, a frieze with a running
 *     scroll and leaves in it, a fillet and a row of beads at the sight edge, and
 *     a carved shell with acanthus scrolls over each corner and a smaller one at
 *     the middle of each side. Painted to the sheet's exact size, so the scroll
 *     and beads come out whole at every corner.
 *   - `giltURL()`: the slim frame every HUD panel is drawn in, as a nine-slice
 *     border image (8 px border, paper in the middle): a torus, beads and a fillet,
 *     with a carved rosette on a block at each corner.
 *   - `paperURL()`: the parchment alone, 64 px, which tiles.
 *   - `sheetURL()`: a loose sheet of parchment with a hand-cut edge, for the cards under the pointer.
 *   - `brassURL()`: a small brass socket, a nine-slice of 4 px, for slots that take a fitting.
 *   - `coinURL(mark)`: a gold doubloon, 11 px, with a red stone (`gem`, the split bar's handle) or a mark struck
 *     in it (`minus`, `plus`, `close`): the ledger's small round buttons.
 *   - `plaqueURL()`: a gold plaque with a red stud in each corner, a nine-slice of 6 px: the ledger's gilt buttons.
 *   Both share the doubloon's colors (`COIN`), drawn at 2 screen px to the pixel.
 *
 * Everything gilt is carved first as a height field and only then lit, from the
 * top left as everything else in the game is, so the corners, scrolls and beads
 * all catch the light the same way.
 */
import { C, BAYER, hash } from './pix.js';
import { RING, RING_RAMPS, ringAt } from './status.js';

/** The gold, from the red-brown bole showing in the hollows to the burnished highlight. */
export const GOLD = [[46, 26, 12], [84, 52, 20], [128, 88, 32], [172, 128, 48], [210, 168, 74], [238, 208, 120], [254, 240, 186]];
const BRASS = [[64, 42, 16], [108, 74, 26], [152, 110, 38], [194, 150, 56], [228, 192, 92], [250, 234, 168]];
const PAPER = [C.paperLo, C.paper, C.paperHi];
const L = (() => { const v = [-0.5, -0.7, 0.85], l = Math.hypot(...v); return v.map((c) => c / l); })();

const dither = (ramp, v, x, y) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * (ramp.length - 1) + BAYER[(y & 3) * 4 + (x & 3)])))];
const pnoise = (x, y, p, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, m = (v) => ((v % p) + p) % p;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(m(xi), m(yi), s), b = hash(m(xi + 1), m(yi), s), c = hash(m(xi), m(yi + 1), s), d = hash(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
/** The parchment's colour at (x, y): grain and blotches that repeat every 64 px. */
export const paperAt = (x, y, soft = 1) => {
  const u = ((x % 64) + 64) % 64, v = ((y % 64) + 64) % 64;
  const blot = pnoise(u / 16, v / 16, 4, 3) * 0.6 + pnoise(u / 8, v / 8, 8, 9) * 0.4;
  return dither(PAPER, 0.2 + blot * 0.75 * soft + 0.35 * (1 - soft) + (hash(u, v, 5) - 0.5) * 0.25, x, y);
};
const dome = (d, r) => (d >= r ? 0 : Math.sqrt(1 - (d / r) ** 2));

/**
 * A height field and the mask of what is gilt, lit into pixels.
 * Hollows are darkened as well as faces turned from the light, as carving is.
 */
class Relief {
  constructor(w, h) { this.w = w; this.h = h; this.H = new Float32Array(w * h); this.G = new Uint8Array(w * h); }
  set(x, y, v) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) { const i = y * this.w + x; this.H[i] = v; this.G[i] = 1; } }
  raise(x, y, v) { if (x >= 0 && y >= 0 && x < this.w && y < this.h) { const i = y * this.w + x; if (!this.G[i] || v > this.H[i]) { this.H[i] = v; this.G[i] = 1; } } }
  at(x, y, fx, fy) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || !this.G[y * this.w + x]) return this.H[fy * this.w + fx] - 0.35;   // falls away at its edges
    return this.H[y * this.w + x];
  }
  /** Paint into an ImageData (or a Pix's `d`); `put(x, y, colour)`. */
  light(put, steep = 3.2) {
    const { w, h, H, G } = this;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!G[i]) continue;
      const gx = (this.at(x + 1, y, x, y) - this.at(x - 1, y, x, y)) * steep, gy = (this.at(x, y + 1, x, y) - this.at(x, y - 1, x, y)) * steep;
      const nl = Math.hypot(gx, gy, 1), dif = (-gx * L[0] - gy * L[1] + L[2]) / nl;
      let v = 0.04 + dif * 0.8 + (H[i] - 0.5) * 0.55;
      if (dif > 0.97 && H[i] > 0.6) v += 0.25;                           // the burnished high points
      put(x, y, dither(GOLD, v, x, y));
    }
  }
}

// ---------------------------------------------------------------------------
// The grand frame
// ---------------------------------------------------------------------------

export const GRAND = 17;          // the moulding's width in art px
export const REACH = 24;          // how far the corner carving comes in from the outer edge

/** The moulding across its width: e is art px in from the outer edge, a along it (whole pattern periods), P the period. */
function grandProfile(e, a) {
  if (e < 1) return 0.12;
  if (e < 6) return 0.3 + 0.7 * Math.sin(Math.PI * (e - 0.5) / 5.6);                 // the torus
  if (e < 7) return 0.2;                                                              // a hollow
  if (e < 14) {                                                                       // the frieze: a running scroll with a leaf in each turn
    const m = 10, t = a * Math.PI * 2;
    const c = m + Math.sin(t) * 1.7, d = Math.abs(e + 0.5 - c);
    let h = 0.32 + 0.55 * dome(d, 1.35);
    // the leaves, curled into the turns, above and below in turn
    const k = Math.round(a * 2 - 0.5), lc = (k + 0.5) / 2, side = k % 2 ? 1 : -1;
    const lx = (a - lc - 0.1 * side) * 9, ly = e + 0.5 - (m - side * 1.8);
    h = Math.max(h, 0.3 + 0.4 * dome(Math.hypot(lx / 1.6, ly / 1.15), 1.25));
    return h;
  }
  if (e < 15) return 0.58;                                                            // the fillet
  if (e < 17) {                                                                       // the beads
    const f = a * 2 % 1 - 0.5;
    return 0.32 + 0.5 * dome(Math.hypot(f * 3, e + 0.5 - 16), 1.35);
  }
  return null;
}

/** A shell's ribs: each lobe rounded across, a sharp groove between, the grooves fading out near the hinge. */
const ribs = (th, k, r) => {
  const f = th * k + 0.5, d = Math.abs(f - Math.round(f));          // 0 at a groove, 0.5 mid-lobe
  return r < 5 ? 1 : 0.62 + 0.38 * Math.sqrt(Math.min(1, d * 2.6));
};

/**
 * Carving over a corner, in the corner's own frame: u along one side and v
 * along the other from the outer corner, mirrored about u = v. A scalloped shell
 * on the diagonal opening inwards, and on each side an acanthus leaf that runs
 * along the moulding and curls up at its tip.
 */
function cornerCarving(u, v) {
  let h = 0;
  // the shell: ribs fanning from the corner's hinge, a scalloped rim standing out over the paper
  const px = u - 6, py = v - 6, r = Math.hypot(px, py), th = Math.atan2(py - px, py + px);   // th: angle off the diagonal
  if (Math.abs(th) < 1.15 && px + py > -2) {
    const R = 25 - 7 * th * th + 1.3 * Math.cos(th * 9);
    if (r < R) {
      h = Math.max(h, (0.5 + 0.5 * Math.sqrt(1 - (r / R) ** 2)) * ribs(th, 9 / Math.PI, r) * (r > R - 1.6 ? 0.85 : 1));
    }
  }
  // the shell's hinge: a rolled boss in the corner
  const boss = dome(Math.hypot(u - 6, v - 6), 4.6);
  if (boss > 0) h = Math.max(h, 0.55 + 0.45 * boss);
  // the acanthus on each side (computed for the u side; v by symmetry, taken by the caller)
  for (const [a, b] of [[u, v], [v, u]]) {
    // a leaf lying along the torus, from the shell out to a curl
    if (a > 10 && a < 34) {
      const t = (a - 10) / 24, c = 4 + 4 * Math.sin(t * Math.PI) * (1 - t), w = 3.4 * Math.sin(Math.PI * Math.min(1, t * 1.15)) + 0.6;
      const lobes = 0.8 + 0.2 * Math.cos(t * 30), k = dome(Math.abs(b - c), w);
      if (k > 0) h = Math.max(h, (0.38 + 0.55 * k) * lobes);
    }
    // the curl at its tip: a volute
    const cx = 33, cy = 6, dx = a - cx, dy = b - cy, rr = Math.hypot(dx, dy);
    if (rr < 4.2) {
      const ang = Math.atan2(dy, dx), spiral = ((rr / 4.2) * 2.2 + ang / (Math.PI * 2)) % 1;
      h = Math.max(h, 0.5 + 0.4 * Math.sin(spiral * Math.PI) - rr * 0.03);
    }
    // a small leaf turned in towards the paper, under the shell
    const lx = a - 15, ly = b - 15;
    if (lx > -4 && lx < 8) {
      const t = (lx + 4) / 12, k = dome(Math.abs(ly + 2 - lx * 0.6), 2.2 * Math.sin(Math.PI * t) + 0.01);
      if (k > 0) h = Math.max(h, 0.32 + 0.5 * k);
    }
  }
  return h;
}

/** A smaller cartouche at the middle of a side: u across the side, v in from its outer edge. */
function middleCarving(u, v) {
  let h = 0;
  const r = Math.hypot(u, v - 4), th = Math.atan2(u, v - 4);
  if (Math.abs(th) < 1.25 && v > 2) {
    const R = 18 - 5 * th * th + 1.1 * Math.cos(th * 9);
    if (r < R) h = (0.5 + 0.5 * Math.sqrt(1 - (r / R) ** 2)) * ribs(th, 9 / Math.PI, r) * (r > R - 1.6 ? 0.85 : 1);
  }
  const boss = dome(Math.hypot(u, v - 4), 3.8);
  if (boss > 0) h = Math.max(h, 0.55 + 0.45 * boss);
  for (const s of [-1, 1]) {
    const a = u * s;
    if (a > 7 && a < 26) {
      const t = (a - 7) / 19, c = 5 + 3 * Math.sin(t * Math.PI), w = 3 * Math.sin(Math.PI * Math.min(1, t * 1.2)) + 0.5;
      const k = dome(Math.abs(v - c), w);
      if (k > 0) h = Math.max(h, (0.38 + 0.55 * k) * (0.8 + 0.2 * Math.cos(t * 26)));
    }
    const dx = a - 26, dy = v - 9, rr = Math.hypot(dx, dy);
    if (rr < 3.5) { const sp = ((rr / 3.5) * 2 + Math.atan2(dy, dx) / (Math.PI * 2)) % 1; h = Math.max(h, 0.5 + 0.4 * Math.sin(sp * Math.PI)); }
  }
  return h;
}

/**
 * Paint the grand frame into `canvas`, w × h art px (the canvas is resized). The
 * inside is left clear, with a shadow along the top and left where the frame
 * stands proud of the paper. `middles`: carve a cartouche at the middle of each side.
 */
export function paintGilt(canvas, w, h, { middles = true } = {}) {
  w = Math.max(2 * REACH + 8, Math.round(w)); h = Math.max(2 * REACH + 8, Math.round(h));
  canvas.width = w; canvas.height = h;
  const rel = new Relief(w, h), M = GRAND;
  // whole periods of scroll along each side, so it comes out even at the corners
  const per = (len) => (len - 2 * M) / Math.max(1, Math.round((len - 2 * M) / 16));
  const pw = per(w), ph = per(h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = Math.min(x, y, w - 1 - x, h - 1 - y);
    if (e >= M) continue;
    // along the side whose edge is nearest; along the length, from the inner corner of the moulding
    const horiz = Math.min(y, h - 1 - y) <= Math.min(x, w - 1 - x);
    const a = horiz ? (x - M) / pw : (y - M) / ph;
    rel.set(x, y, grandProfile(e, a));
  }
  // the carving over each corner and the middle of each side
  const carve = (fn, ox, oy, sx, sy, swap, size) => {
    for (let j = 0; j < size[1]; j++) for (let i = 0; i < size[0]; i++) {
      const x = ox + sx * i, y = oy + sy * j;
      const v = swap ? fn(j, i) : fn(i, j);
      if (v > 0.05) rel.raise(x, y, v);
    }
  };
  for (const [ox, sx] of [[0, 1], [w - 1, -1]]) for (const [oy, sy] of [[0, 1], [h - 1, -1]]) carve(cornerCarving, ox, oy, sx, sy, false, [40, 40]);
  if (middles) {
    const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
    for (const [oy, sy] of [[0, 1], [h - 1, -1]]) for (let j = 0; j < 24; j++) for (let i = -30; i <= 30; i++) { const v = middleCarving(i, j); if (v > 0.05) rel.raise(cx + i, oy + sy * j, v); }
    if (h > 160) for (const [ox, sx] of [[0, 1], [w - 1, -1]]) for (let j = 0; j < 24; j++) for (let i = -30; i <= 30; i++) { const v = middleCarving(i, j); if (v > 0.05) rel.raise(ox + sx * j, cy + i, v); }
  }
  const g = canvas.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  const put = (x, y, c, a = 255) => { const i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a; };
  // where the frame stands proud of the paper it throws a shadow down and to the right
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) {
    const i = y * w + x;
    if (rel.G[i]) continue;
    const near = (dx, dy) => { const xx = x - dx, yy = y - dy; return xx >= 0 && yy >= 0 && rel.G[yy * w + xx]; };
    if (near(1, 1) || near(0, 1) || near(1, 0)) put(x, y, C.ink, 120);
    else if (near(2, 2) || near(0, 2) || near(2, 0)) put(x, y, C.ink, 50);
  }
  rel.light(put);
  // a dark line round the outside, where the frame meets the wall
  for (let x = 0; x < w; x++) { put(x, 0, GOLD[0]); put(x, h - 1, GOLD[0]); }
  for (let y = 0; y < h; y++) { put(0, y, GOLD[0]); put(w - 1, y, GOLD[0]); }
  g.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Keep a grand frame painted on a canvas laid over an element, two screen
 * pixels to the art pixel, repainted when the element changes size.
 * The canvas is put first in `el`, which should be positioned.
 */
export function frameElement(el, opts = {}) {
  const cv = document.createElement('canvas');
  cv.className = 'gilt-frame';
  cv.setAttribute('aria-hidden', 'true');
  Object.assign(cv.style, { position: 'absolute', left: '0', top: '0', pointerEvents: 'none', imageRendering: 'pixelated', zIndex: '2' });
  el.prepend(cv);
  let key = '';
  const paint = () => {
    const r = el.getBoundingClientRect(), w = Math.ceil(r.width / 2), h = Math.ceil(r.height / 2);
    if (!w || !h || key === w + 'x' + h) return;
    key = w + 'x' + h;
    paintGilt(cv, w, h, opts);
    cv.style.width = w * 2 + 'px'; cv.style.height = h * 2 + 'px';
  };
  new ResizeObserver(paint).observe(el);
  paint();
  return cv;
}

// ---------------------------------------------------------------------------
// The slim frame, the parchment and the brass socket
// ---------------------------------------------------------------------------

const toURL = (w, h, draw) => {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  draw((x, y, c, a = 255) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a; });
  g.putImageData(img, 0, 0);
  return cv.toDataURL();
};

/** The parchment alone: 64 px square, tiles. `soft` below 1 for a wide sheet, so its blotches don't repeat like wallpaper. */
export const paperURL = (soft = 1) => toURL(64, 64, (put) => { for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) put(x, y, paperAt(x, y, soft)); });

/**
 * A loose sheet of parchment, for the cards that come up under the pointer (.inventory-pop), as a nine-slice border
 * image: 76 px square, a 6 px edge round 64 px of paper that tiles. Used as `border-image: var(--sheet) 6 fill repeat`.
 * Only a little is done to it, so the words on it stay easy to read: its edge is cut by hand (in and out by a pixel
 * along its length, the corners rounded off), a brown line round it, and the paper browned for two or three px inside
 * that, as a sheet that has been handled is. The paper itself is the ledger's, kept pale and even.
 */
export const SHEET = { size: 76, edge: 6 };
/** How far in the sheet's edge lies at `a` px along side `side` (0 to 3): 0 or 1, in runs, the same every 64 px so it tiles. */
const sheetCut = (a, side) => (pnoise((((a % 64) + 64) % 64) / 4, side * 5.3, 16, 31 + side) > 0.6 ? 1 : 0);
/** Is (x, y) on the sheet? */
export function sheetHas(x, y) {
  const N = SHEET.size, B = SHEET.edge;
  if (x < 0 || y < 0 || x >= N || y >= N) return false;
  const l = x - sheetCut(y - B, 0), r = N - 1 - x - sheetCut(y - B, 1), t = y - sheetCut(x - B, 2), b = N - 1 - y - sheetCut(x - B, 3);
  if (l < 0 || r < 0 || t < 0 || b < 0) return false;
  return Math.min(l, r) + Math.min(t, b) >= 2;      // the corners rounded off
}
const SHEET_LINE = [104, 74, 40], SHEET_STAIN = [[196, 164, 108], C.paperLo, C.paper];
export const sheetURL = () => toURL(SHEET.size, SHEET.size, (put) => {
  const N = SHEET.size, B = SHEET.edge;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    if (!sheetHas(x, y)) continue;
    // how deep into the sheet this pixel lies: 0 on its edge
    let d = 4;
    for (let r = 1; r < 4 && d === 4; r++) for (let j = -r; j <= r && d === 4; j++) for (let i = -r; i <= r; i++) if (Math.abs(i) + Math.abs(j) <= r && !sheetHas(x + i, y + j)) { d = r - 1; break; }
    const paper = paperAt(x - B, y - B, 0.4);
    if (d === 0) put(x, y, SHEET_LINE);
    else if (d < 4) put(x, y, dither([...SHEET_STAIN, paper], (d - 0.6) / 2.6 + (hash(x, y, 17) - 0.5) * 0.2, x, y));
    else put(x, y, paper);
  }
});

/**
 * A HUD panel's frame as a data URL: 80 px square, the outer 8 px a slim gilt
 * moulding with a carved block at each corner, the middle 64 px paper that tiles.
 * Used as `border-image: var(--parch) 8 fill repeat`.
 */
export function giltURL() {
  const N = 80, B = 8, rel = new Relief(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const e = Math.min(x, y, N - 1 - x, N - 1 - y);
    if (e >= 7) continue;
    const horiz = Math.min(y, N - 1 - y) <= Math.min(x, N - 1 - x);
    const a = horiz ? x - B : y - B;
    let v;
    if (e < 1) v = 0.12;
    else if (e < 4) v = 0.32 + 0.68 * Math.sin(Math.PI * (e - 0.5) / 3.6);           // the torus
    else if (e < 6) {                                                               // a twisted cable, a strand every 4 px
      const f = ((((a + (e - 4) * 1.5) % 4) + 4) % 4) / 4;
      v = 0.3 + 0.5 * Math.sin(Math.PI * f);
    } else v = 0.62;                                                                // the fillet at the sight edge
    rel.set(x, y, v);
  }
  // a block at each corner with a rosette carved on it, lit on its own so the moulding beside it tiles cleanly
  const blocks = new Relief(N, N);
  for (const [ox, sx] of [[0, 1], [N - 1, -1]]) for (const [oy, sy] of [[0, 1], [N - 1, -1]]) {
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
      const x = ox + sx * i, y = oy + sy * j;
      const r = Math.hypot(i - 3.5, j - 3.5), th = Math.atan2(j - 3.5, i - 3.5);
      let v = i === 0 || j === 0 || i === 7 || j === 7 ? 0.25 : 0.5;                 // the block, its edges chamfered
      if (r < 3.2) v = 0.5 + 0.45 * Math.sqrt(1 - (r / 3.2) ** 2) * (0.75 + 0.25 * Math.cos(th * 4 + 0.8));
      blocks.set(x, y, v);
    }
  }
  return toURL(N, N, (put) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) put(x, y, paperAt(x - B, y - B));
    // the frame's shadow on the paper, inside its top and left
    for (let i = 7; i < N - 7; i++) { put(i, 7, C.edge); put(7, i, C.edge); }
    rel.light(put, 2.6);
    blocks.light(put, 2.6);
    for (let i = 0; i < N; i++) { put(i, 0, GOLD[0]); put(i, N - 1, GOLD[0]); put(0, i, GOLD[0]); put(N - 1, i, GOLD[0]); }
  });
}

/** A brass socket: 12 px, a 4 px rolled rim round a dark recess. `border-image: var(--brass) 4 fill`. */
export function brassURL() {
  const N = 12;
  return toURL(N, N, (put) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const e = Math.min(x, y, N - 1 - x, N - 1 - y);
      const top = Math.min(x, y) <= Math.min(N - 1 - x, N - 1 - y);
      if (e === 0) put(x, y, BRASS[0]);
      else if (e < 3) put(x, y, dither(BRASS, (top ? 0.75 : 0.35) + (e === 1 ? 0.15 : -0.1) * (top ? 1 : -1), x, y));
      else if (e === 3) put(x, y, top ? C.ink : BRASS[2]);
      else put(x, y, [72, 54, 34], 0);
    }
  });
}

/** The ledger's gilt controls' colors: ink, gold lit to shaded, the red stone and its glint. */
const COIN = { K: [56, 38, 22], H: [250, 234, 168], G: [224, 176, 76], D: [168, 116, 40], S: [122, 80, 24], R: [166, 48, 30], r: [232, 115, 90], Q: [104, 26, 18], E: [46, 30, 16], e: [76, 50, 26] };
const paintGrid = (rows) => toURL(rows[0].length, rows.length, (put) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (COIN[ch]) put(x, y, COIN[ch]); })));
/**
 * A gold doubloon, 11 px: ink round its edge, its rim lit at the top left and shaded at the bottom right, an engraved
 * ring, and in the ring a mark (5 x 5): a red stone held by four ink prongs, or a sign struck in ink or red.
 */
const COIN_RIM = `
...KKKKK...
.KKHHHHGKK.
.KHGDDDGSK.
KHG.....GSK
KHD.....DSK
KHD.....DSK
KGD.....DSK
KGG.....SSK
.KGSDDDSSK.
.KKSSSSSKK.
...KKKKK...`.trim().split('\n');
const COIN_MARKS = {
  gem:   ['DGKGD', 'GrRRG', 'KRRRK', 'GRRRG', 'DGKGD'],
  minus: ['DGGGD', 'GGGGG', 'GKKKG', 'GGGGG', 'DGGGD'],
  plus:  ['DGGGD', 'GGKGG', 'GKKKG', 'GGKGG', 'DGGGD'],
  close: ['DGGGD', 'GRGRG', 'GGRGG', 'GRGRG', 'DGGGD'],
};
export function coinURL(mark = 'gem') {
  const m = COIN_MARKS[mark];
  return paintGrid(COIN_RIM.map((row, y) => (y >= 3 && y <= 7 ? row.slice(0, 3) + m[y - 3] + row.slice(8) : row)));
}
/**
 * A mod slot, 7 px (drawn at 2 px to the pixel): a round gold bezel, ink round it, lit at the top left and shaded at
 * the bottom right. Empty, its setting is a dark recess, shadowed under its top-left lip; filled, it holds the ledger's
 * red stone, a glint at its top left.
 */
const SLOT_BEZEL = ['..KKK..', '.KHGGK.', 'KH...DK', 'KG...SK', 'KG...SK', '.KDSSK.', '..KKK..'];
const SLOT_SETTING = { on: ['rRR', 'RRQ', 'RQQ'], off: ['EEE', 'EEe', 'Eee'] };
export function slotURL(filled) {
  const m = SLOT_SETTING[filled ? 'on' : 'off'];
  return paintGrid(SLOT_BEZEL.map((row, y) => (y >= 2 && y <= 4 ? row.slice(0, 2) + m[y - 2] + row.slice(5) : row)));
}
/**
 * A gauge's frame, 7 px, a nine-slice of 2 (`border-image: url(...) 2 fill`, at 2 px to the pixel): a thin gold rim,
 * lit at the top left and shaded at the bottom right, ink round it, its corners rounded off.
 */
export function gaugeURL() {
  return paintGrid([
    '.KKKKK.',
    'KHGGGDK',
    'KG...SK',
    'KG...SK',
    'KG...SK',
    'KDSSSSK',
    '.KKKKK.',
  ]);
}
/**
 * The ring round a status icon as an image: its shape and colors are in src/client/status.js (ringAt, RING_RAMPS).
 * `kind`: 'buff', 'nerf' or 'off'; only 'off' carries the dark disc the picture sits on. `shape`: RING, or RING_SMALL.
 */
export function ringURL(kind, shape = RING) {
  const ramp = RING_RAMPS[kind], N = shape.size;
  return toURL(N, N, (put) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = ringAt(x, y, L, shape);
      if (v === null) continue;
      if (v === 'ink') put(x, y, [28, 18, 10]);
      else if (v === 'disc') { if (kind === 'off') put(x, y, [24, 19, 14], 235); }
      else put(x, y, ramp[Math.min(ramp.length - 1, Math.floor(v * ramp.length))]);
    }
  });
}
/**
 * A chart pin's seal, 17 px (drawn at 2 px to the pixel): a round gold seal with ink round it, its rim lit at the top
 * left and shaded at the bottom right, an engraved ring, and on its face the ledger's red stone; chosen (`on`), the face
 * is red with a gold tick struck on it.
 */
export function sealURL(on = false) {
  const N = 17, c = 8, tick = new Set(['-3,0', '-2,1', '-1,2', '0,1', '1,0', '2,-1', '3,-2', '-3,-1', '-2,0', '-1,1', '0,0', '1,-1', '2,-2']);
  const rows = [];
  for (let y = 0; y < N; y++) {
    let row = '';
    for (let x = 0; x < N; x++) {
      const dx = x - c, dy = y - c, r = Math.hypot(dx, dy), lit = dx + dy < 0, d = Math.abs(dx) + Math.abs(dy);
      if (r > 8.3) row += '.';
      else if (r > 7.3) row += 'K';
      else if (r > 6.4) row += lit ? 'H' : 'S';
      else if (r > 5.4) row += lit ? 'G' : 'D';
      else if (r > 4.5) row += lit ? 'S' : 'H';                                     // the engraved ring
      else if (on) row += tick.has(dx + ',' + dy) ? 'H' : lit ? 'R' : 'Q';
      else if (d <= 2) row += dx + dy <= -2 ? 'r' : dx + dy >= 2 ? 'Q' : 'R';        // the stone, its glint at the top left
      else row += d === 3 && lit ? 'D' : 'G';
    }
    rows.push(row);
  }
  return paintGrid(rows);
}
/** A gold piece beside an amount, 5 px: ink round it, lit at the top left and shaded at the bottom right. */
export const pennyURL = () => paintGrid(['.KKK.', 'KHGGK', 'KGGDK', 'KGDSK', '.KKK.']);

/** The split bar's handle. */
export const knobURL = () => coinURL('gem');

/**
 * A gold plaque, 13 px, a nine-slice of 6 (`border-image: var(--inv-plaque) 6 fill`, at 2 px to the pixel): ink round
 * it, a rim lit at the top left and shaded at the bottom right, an engraved line inside, and a red stud in each corner.
 */
export function plaqueURL() {
  const N = 13, rows = [];
  for (let y = 0; y < N; y++) {
    let row = '';
    for (let x = 0; x < N; x++) {
      const e = Math.min(x, y, N - 1 - x, N - 1 - y), lit = Math.min(x, y) <= Math.min(N - 1 - x, N - 1 - y);
      row += e === 0 ? 'K' : e === 1 ? (lit ? 'H' : 'S') : e === 2 ? (lit ? 'G' : 'D') : e === 4 ? (lit ? 'D' : 'H') : 'G';
    }
    rows.push([...row]);
  }
  for (const [cx, cy] of [[2, 2], [N - 4, 2], [2, N - 4], [N - 4, N - 4]]) {   // the studs, lit from the top left
    rows[cy][cx] = 'r'; rows[cy][cx + 1] = 'R'; rows[cy + 1][cx] = 'R'; rows[cy + 1][cx + 1] = 'K';
  }
  return paintGrid(rows.map((r) => r.join('')));
}

/** The tarred deal of a ship's hold, and the paler, rougher boards of a crate, darkest to lightest. */
export const HOLD_WOOD = [[50, 31, 16], [78, 50, 27], [96, 62, 34], [110, 72, 40], [126, 84, 48]];
export const CRATE_WOOD = [[80, 58, 34], [112, 84, 52], [132, 100, 64], [148, 114, 74], [166, 130, 86]];
/**
 * One cell's worth of planking, 18 px square (as many as an item has voxels to a cell, so the boards are drawn at
 * the same size of pixel as what stands on them), to be laid under each cell: three boards with a dark seam between
 * and a faint grain along them. Kept quiet, so it does not take the eye from what stands on it. `across` runs the
 * boards side to side (a crate's), else up and down (a deck's). `seed` gives another set of boards.
 */
export function boardsURL({ ramp = HOLD_WOOD, across = false, seed = 1 } = {}) {
  const N = 18, B = 6, mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return toURL(N, N, (put) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const along = across ? x : y, perp = across ? y : x, board = Math.floor(perp / B), p = perp % B;
      if (p === 0) { put(x, y, ramp[1]); continue; }                                  // the seam
      const base = mix(ramp[2], ramp[3], hash(board, 0, seed) * 0.6);                    // each board its own flat shade
      const streak = hash(perp, Math.floor(along / 5), seed + 3) > 0.82;                 // now and then a line of grain
      put(x, y, p === 1 ? mix(base, ramp[4], 0.35) : streak ? mix(base, ramp[1], 0.3) : base);
    }
  });
}
