/**
 * The HUD's pictures, painted pixel by pixel in the opening chart's style
 * (src/client/pix.js) and shown at two screen pixels to the art pixel:
 *
 *   - the parchment every panel is drawn on, as a nine-slice border image;
 *   - the ship's compass: a mahogany ring, a brass bezel with cable moulding
 *     and rivets, a parchment card with an inked rose under glass, and
 *     markers for her heading, home and the nearest friendly port, and no words;
 *   - the wind dial beside it: the wind as a blue arrow, her hull as she lies,
 *     and a red wedge where she cannot sail;
 *   - the shipwright's plan of the ship, washed in colour by her condition.
 */
import { C, BAYER, hash, vnoise, Pix } from './pix.js';
import { level } from './hud.js';

const WOOD = [[40, 22, 14], [66, 37, 21], [94, 55, 31], [124, 76, 42], [156, 101, 56], [190, 134, 78]];
const BRASS = [[64, 42, 16], [108, 74, 26], [152, 110, 38], [194, 150, 56], [228, 192, 92], [250, 234, 168]];
const PAPER = [C.paperLo, C.paper, C.paperHi];
const SEAINK = [52, 92, 128];
const WASHES = { ok: [150, 176, 98], warn: [222, 178, 84], bad: [204, 104, 72] };
const SEA = [116, 166, 186], SEAHI = [200, 230, 236];
const FIRE = [[232, 96, 36], [255, 196, 90]];
const LIGHT = [-0.6, -0.8];                 // the light comes from the top left, as on the ships

const dither = (ramp, v, x, y) => ramp[Math.max(0, Math.min(ramp.length - 1, Math.floor(v * (ramp.length - 1) + BAYER[(y & 3) * 4 + (x & 3)])))];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** Value noise that repeats every `p` cells, so a tile of paper joins its neighbours. */
const pnoise = (x, y, p, s) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, m = (v) => ((v % p) + p) % p;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(m(xi), m(yi), s), b = hash(m(xi + 1), m(yi), s), c = hash(m(xi), m(yi + 1), s), d = hash(m(xi + 1), m(yi + 1), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

// ---------------------------------------------------------------------------
// Parchment
// ---------------------------------------------------------------------------

/**
 * A panel's parchment as a data URL: 80 px square, the outer 8 px a frame
 * (a foxed edge, a double rule in ink, a ringed boss at each corner), the
 * middle 64 px paper that tiles. Used as `border-image: var(--parch) 8 fill`.
 */
export function parchmentURL() {
  const N = 80, B = 8, pix = new Pix(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // the paper: grain and blotches that repeat every 64 px, lined up with the middle slice
    const u = x - B, v = y - B;
    const blot = pnoise(u / 16, v / 16, 4, 3) * 0.6 + pnoise(u / 8, v / 8, 8, 9) * 0.4;
    const grain = hash(((u % 64) + 64) % 64, ((v % 64) + 64) % 64, 5);
    let c = dither(PAPER, 0.2 + blot * 0.75 + (grain - 0.5) * 0.25, x, y);
    // foxed and browned towards the edge
    const e = Math.min(x, y, N - 1 - x, N - 1 - y);
    if (e < 2) c = hash(((u % 64) + 64) % 64, ((v % 64) + 64) % 64, 7) < (e === 0 ? 0.65 : 0.25) ? C.burn : C.edge;
    else if (e < 3 && grain < 0.3) c = C.paperLo;
    pix.plot(x, y, c);
  }
  // the double rule
  const rule = (k, col) => { pix.line(k, k, N - 1 - k, k, col); pix.line(k, N - 1 - k, N - 1 - k, N - 1 - k, col); pix.line(k, k, k, N - 1 - k, col); pix.line(N - 1 - k, k, N - 1 - k, N - 1 - k, col); };
  rule(2, C.ink); rule(4, C.faded);
  // a boss at each corner, as on the chart's cartouche
  for (const [cx, cy] of [[3, 3], [N - 4, 3], [3, N - 4], [N - 4, N - 4]]) {
    pix.disc(cx, cy, 2.6, C.paperHi); pix.ring(cx, cy, 3, C.ink); pix.plot(cx, cy, C.red);
  }
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  cv.getContext('2d').putImageData(pix.img, 0, 0);
  return cv.toDataURL();
}

// ---------------------------------------------------------------------------
// The compass
// ---------------------------------------------------------------------------

const SIZE = 64, MID = 32;
const R_OUT = 31.5, R_WOOD = 26.5, R_CARD = 22.5;
const TEX = 3, TR = Math.ceil(R_CARD * TEX), TS = TR * 2;   // the card is painted at three times the size, then sampled turned
const HOUSE = ['...k...', '..krk..', '.krrrk.', 'krrrrrk', '.kLLLk.', '.kLkLk.', '.kkkkk.'];
const ANCHOR = ['..kkk..', '..kLk..', '..kkk..', 'kkkkkkk', '...k...', 'k..k..k', 'kk.k.kk', '.kkkkk.'];
const SPRITE_COLS = { k: C.ink, r: C.red, L: C.paperHi };
// the inks the card is drawn in
const CARD_INKS = [C.paper, C.paperLo, C.paperHi, C.faded, C.ink, C.red, [222, 120, 90], [214, 176, 96], [196, 128, 98], [176, 150, 112]];
const nearest = (c) => {
  let best = CARD_INKS[0], bd = Infinity;
  for (const k of CARD_INKS) { const d = (k[0] - c[0]) ** 2 + (k[1] - c[1]) ** 2 + (k[2] - c[2]) ** 2; if (d < bd) { bd = d; best = k; } }
  return best === C.paper ? PAPER[1] : best;
};

/** The mahogany ring and brass bezel, which never turn: painted once. */
function paintBowl() {
  const img = new ImageData(SIZE, SIZE), d = img.data;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const ox = x + 0.5 - MID, oy = y + 0.5 - MID, r = Math.hypot(ox, oy), i = (y * SIZE + x) * 4;
    const ux = ox / (r || 1), uy = oy / (r || 1), facing = ux * LIGHT[0] + uy * LIGHT[1];
    const ang = Math.atan2(oy, ox);
    let c = null, a = 255;
    if (r > R_OUT) {
      // its shadow on the paper, down and to the right
      if (Math.hypot(ox - 1.5, oy - 2.5) < R_OUT) { c = C.ink; a = 80; }
    } else if (r > R_OUT - 1) c = C.ink;
    else if (r > R_WOOD) {
      // a turned mahogany ring in eight segments, the grain running round it
      const t = (r - R_WOOD) / (R_OUT - 1 - R_WOOD);
      const seg = ((ang / (Math.PI / 4)) % 1 + 1) % 1;
      const grain = vnoise(ang * r * 0.35, r * 1.7, Math.floor((ang + Math.PI) / (Math.PI / 4)) * 13);
      let v = 0.5 - 0.55 * Math.cos(Math.PI * t) * facing + (grain - 0.5) * 0.45;
      if (seg < 0.03 || seg > 0.985) v -= 0.4;                           // the joins between segments
      c = dither(WOOD, v, x, y);
    } else if (r > R_WOOD - 1) c = WOOD[0];
    else if (r > R_CARD) {
      // the brass bezel: rolled edges and a twisted cable moulding between them
      const t = (r - R_CARD) / (R_WOOD - 1 - R_CARD);
      let v = 0.55 - 0.6 * Math.cos(Math.PI * t) * facing;
      const rope = (((ang * 18 / Math.PI) + t * 2.2) % 1 + 1) % 1;
      if (t > 0.25 && t < 0.8) v += rope < 0.35 ? -0.3 : rope < 0.5 ? 0.15 : 0;
      c = dither(BRASS, v, x, y);
    } else continue;                                                       // the card is painted each time
    if (!c) continue;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = a;
  }
  // rivets round the bezel, between the points
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4 + Math.PI / 8, rr = (R_WOOD + R_OUT) / 2 - 0.5;
    const rx = Math.round(MID - 0.5 + Math.cos(a) * rr), ry = Math.round(MID - 0.5 + Math.sin(a) * rr);
    const put = (x, y, c) => { const i = (y * SIZE + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; };
    put(rx, ry, BRASS[3]); put(rx + 1, ry, BRASS[2]); put(rx, ry + 1, BRASS[2]); put(rx + 1, ry + 1, BRASS[0]); put(rx, ry, BRASS[5]);
  }
  return img;
}

/** The compass card at three times the size, north up: a rose in ink and red, a coloured ring, the degrees. */
function paintCard() {
  const pix = new Pix(TS, TS), c = TR, R = TR - 1;
  // lines drawn three texels wide, so they survive being shrunk to a pixel
  const thick = (x0, y0, x1, y1, col) => { for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) pix.line(x0 + a - 0.5, y0 + b - 0.5, x1 + a - 0.5, y1 + b - 0.5, col); };
  const ring = (r, col) => { for (let k = 0; k < 3; k++) pix.ring(c, c, r - k + 1, col); };
  // a wash ring, hand-coloured in quarters as on the old charts
  for (let y = 0; y < TS; y++) for (let x = 0; x < TS; x++) {
    const ox = x + 0.5 - c, oy = y + 0.5 - c, r = Math.hypot(ox, oy);
    if (r > R * 0.64 && r < R * 0.84) {
      const q = Math.floor(((Math.atan2(oy, ox) + Math.PI * 2.25) % (Math.PI * 2)) / (Math.PI / 2));
      pix.plot(x, y, q % 2 ? [214, 176, 96] : [196, 128, 98]);
    }
  }
  ring(R * 0.64, C.ink); ring(R * 0.84, C.ink); ring(R * 0.99, C.ink);
  // the degrees round the edge: every ten, longer every thirty
  for (let k = 0; k < 36; k++) {
    const a = k * Math.PI / 18, len = k % 3 === 0 ? 0.13 : 0.07;
    thick(c + Math.cos(a) * R * 0.97, c + Math.sin(a) * R * 0.97, c + Math.cos(a) * R * (0.97 - len), c + Math.sin(a) * R * (0.97 - len), k % 3 ? C.faded : C.ink);
  }
  // the rose: sixteen points, the long four over the eight over the eight short
  const points = [[16, 0.4, Math.PI / 16], [8, 0.52, Math.PI / 8], [4, 0.62, 0]];
  for (const [n, len, off] of points) {
    const w = R * len * (n === 4 ? 0.22 : 0.19);
    for (let j = 0; j < n; j++) {
      const t = j / n * Math.PI * 2 - Math.PI / 2 + off;
      const tx = c + Math.cos(t) * R * len, ty = c + Math.sin(t) * R * len;
      const lx = c + Math.cos(t - Math.PI / 2) * w, ly = c + Math.sin(t - Math.PI / 2) * w;
      const rx = c + Math.cos(t + Math.PI / 2) * w, ry = c + Math.sin(t + Math.PI / 2) * w;
      const north = n === 4 && j === 0;
      pix.tri(c, c, tx, ty, lx, ly, north ? C.red : n === 16 ? C.faded : C.ink);
      pix.tri(c, c, tx, ty, rx, ry, north ? [222, 120, 90] : C.paperHi);
      thick(tx, ty, lx, ly, C.ink); thick(tx, ty, rx, ry, C.ink);
    }
  }
  return pix;
}

export class Compass {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = canvas.height = SIZE;
    this.g = canvas.getContext('2d');
    this.bowl = paintBowl();
    this.card = paintCard();
    this.img = new ImageData(SIZE, SIZE);
    this.angle = null; this.spin = 0; this.key = '';
  }

  /**
   * opts.cam: the camera ({ angle, cos, sin }); opts.squash: the camera's pitch;
   * heading: a world angle; home, port: world offsets { dx, dy } or null.
   * The card swings after the camera and settles, as a real one does.
   */
  draw({ cam, squash, heading, home, port }, dt) {
    if (this.angle === null) this.angle = cam.angle;
    // a damped spring: the card lags a turn, overshoots a little and comes to rest
    let err = cam.angle - this.angle;
    err = Math.atan2(Math.sin(err), Math.cos(err));
    this.spin += (err * 40 - this.spin * 7) * dt;
    this.angle += this.spin * dt;
    if (Math.abs(err) < 0.0005 && Math.abs(this.spin) < 0.001) { this.angle = cam.angle; this.spin = 0; }
    const key = [this.angle.toFixed(3), heading.toFixed(2), home ? Math.atan2(home.dy, home.dx).toFixed(2) : '', port ? Math.atan2(port.dy, port.dx).toFixed(2) : '', cam.angle.toFixed(3)].join(':');
    if (key === this.key) return;
    this.key = key;

    const d = this.img.data, bowl = this.bowl.data, card = this.card.d;
    d.set(bowl);
    const ca = Math.cos(this.angle), sa = Math.sin(this.angle);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const ox = x + 0.5 - MID, oy = y + 0.5 - MID, r = Math.hypot(ox, oy);
      if (r > R_CARD) continue;
      // the card as the camera sees it: undo the pitch and the turn, keeping the radius
      const u = ox, v = oy / squash;
      let wx = u * ca - v * sa, wy = u * sa + v * ca;
      const l = Math.hypot(wx, wy) || 1;
      wx *= r / l; wy *= r / l;
      // average the 3 x 3 texels under this pixel, then take the nearest of the card's inks: clean lines, no speckle
      let ar = 0, ag = 0, ab = 0;
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
        // the pixel's footprint turns with the card, so step along it in card space
        const sx = wx + (k * ca - j / squash * sa) / 3, sy = wy + (k * sa + j / squash * ca) / 3;
        const tx = Math.floor(TR + sx * TEX), ty = Math.floor(TR + sy * TEX), ti = (ty * TS + tx) * 4;
        let c = PAPER[1];
        if (tx >= 0 && ty >= 0 && tx < TS && ty < TS && card[ti + 3] > 0) c = mix(PAPER[1], [card[ti], card[ti + 1], card[ti + 2]], card[ti + 3] / 255);
        ar += c[0]; ag += c[1]; ab += c[2];
      }
      let col = nearest([ar / 9, ag / 9, ab / 9]);
      if (col === PAPER[1]) col = dither(PAPER, 0.55 + (hash(Math.floor(wx + 40), Math.floor(wy + 40), 3) - 0.5) * 0.5, x, y);
      // the bezel's shadow falls on the card's upper left
      const facing = (ox / (r || 1)) * LIGHT[0] + (oy / (r || 1)) * LIGHT[1];
      const sh = r > R_CARD - 4 && facing > 0 ? facing * (r - (R_CARD - 4)) / 4 : 0;
      if (sh > BAYER[(y & 3) * 4 + (x & 3)] * 0.9) col = mix(col, C.ink, 0.35);
      const i = (y * SIZE + x) * 4;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
    }
    const plot = (x, y, c, a = 1) => {
      x |= 0; y |= 0;
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
      const i = (y * SIZE + x) * 4;
      d[i] += (c[0] - d[i]) * a; d[i + 1] += (c[1] - d[i + 1]) * a; d[i + 2] += (c[2] - d[i + 2]) * a; d[i + 3] = 255;
    };
    // a world direction as it lies on the screen, as a unit vector
    const screen = (dx, dy) => {
      const sx = dx * cam.cos + dy * cam.sin, sy = (-dx * cam.sin + dy * cam.cos) * squash, l = Math.hypot(sx, sy) || 1;
      return [sx / l, sy / l];
    };
    const at = (u, r) => [MID - 0.5 + u[0] * r, MID - 0.5 + u[1] * r];
    const line = (x0, y0, x1, y1, c, every = 1) => {
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let e = dx + dy, n = 0;
      for (;;) {
        if (n++ % every === 0) plot(x0, y0, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * e;
        if (e2 >= dy) { e += dy; x0 += sx; }
        if (e2 <= dx) { e += dx; y0 += sy; }
      }
    };
    const sprite = (rows, cx, cy, cols, halo) => {
      const h = rows.length, w = rows[0].length, x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2);
      const on = (i, j) => j >= 0 && j < h && i >= 0 && i < w && rows[j][i] !== '.';
      if (halo) for (let j = -1; j <= h; j++) for (let i = -1; i <= w; i++) if (!on(i, j) && (on(i - 1, j) || on(i + 1, j) || on(i, j - 1) || on(i, j + 1))) plot(x0 + i, y0 + j, halo);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (on(i, j)) plot(x0 + i, y0 + j, cols[rows[j][i]] || cols.X);
    };
    // glass: a curved glare to the upper left, dithered, and a glint
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const ox = x + 0.5 - MID, oy = y + 0.5 - MID, r = Math.hypot(ox, oy);
      if (r > R_CARD) continue;
      const g = Math.hypot(ox + 4, oy + 4);
      if (g > 14.5 && g < 17.5 && ox + oy < -14 && BAYER[(y & 3) * 4 + (x & 3)] < 0.45) plot(x, y, [255, 252, 236], 0.55);
    }
    plot(MID - 12, MID - 10, [255, 255, 245]); plot(MID - 11, MID - 11, [255, 255, 245]); plot(MID - 10, MID - 12, [255, 255, 245]);
    // the pin the card turns on
    plot(MID - 1, MID - 1, BRASS[5]); plot(MID, MID - 1, BRASS[3]); plot(MID - 1, MID, BRASS[3]); plot(MID, MID, BRASS[1]);
    // her heading: a red and brass pointer on the bezel, aiming in
    {
      const u = screen(Math.cos(heading), Math.sin(heading)), px = -u[1], py = u[0];
      const [tx, ty] = at(u, R_CARD - 2.5), [bx, by] = at(u, R_WOOD + 0.5);
      for (let k = 0; k <= 7; k++) {
        const f = k / 7, cx = bx + (tx - bx) * f, cy = by + (ty - by) * f, w = 2.6 * (1 - f) + 0.2;
        for (let s = -w; s <= w; s += 0.5) plot(cx + px * s, cy + py * s, s < 0 ? [220, 80, 50] : C.red);
      }
      line(bx - px * 3, by - py * 3, tx, ty, C.ink); line(bx + px * 3, by + py * 3, tx, ty, C.ink);
      line(bx - px * 3, by - py * 3, bx + px * 3, by + py * 3, C.ink);
    }
    // markers on the mahogany: the nearest friendly port, and home
    if (port) { const [x, y] = at(screen(port.dx, port.dy), (R_WOOD + R_OUT) / 2 - 0.5); sprite(ANCHOR, x + 0.5, y + 0.5, SPRITE_COLS, C.paperHi); }
    if (home) { const [x, y] = at(screen(home.dx, home.dy), (R_WOOD + R_OUT) / 2 - 0.5); sprite(HOUSE, x + 0.5, y + 0.5, SPRITE_COLS, C.paperHi); }
    this.g.putImageData(this.img, 0, 0);
  }
}

// ---------------------------------------------------------------------------
// The wind dial
// ---------------------------------------------------------------------------

const WS = 48, WM = 24, W_OUT = 23.5, W_FACE = 19.5;
const NOGO = [[204, 104, 72], [228, 130, 96]], NOGO_HOT = [[214, 70, 44], [240, 112, 72]];
const HULL = [[94, 55, 31], [124, 76, 42], [156, 101, 56], [196, 150, 96]];

/**
 * A small brass-rimmed dial beside the compass, laid flat the way the camera
 * sees the sea, so it turns with the view as the sea does:
 *   - the wind as a bold blue arrow, blowing the way it blows on the screen;
 *   - her hull at the middle, bow the way she is heading;
 *   - a red wedge into the wind where she cannot sail (bright when her bow is
 *     in it), and two gold pips at the best she can point to windward.
 */
export class WindDial {
  constructor(canvas) {
    this.canvas = canvas;
    canvas.width = canvas.height = WS;
    this.g = canvas.getContext('2d');
    this.img = new ImageData(WS, WS);
    this.key = '';
  }

  /** cam, squash: as for the compass; heading, wind: world angles (wind: the way it blows to); noGo, best: radians off the wind. */
  draw({ cam, squash, heading, wind, noGo, best }) {
    const key = [cam.angle.toFixed(3), heading.toFixed(2), wind.toFixed(2), noGo.toFixed(2), best.toFixed(2)].join(':');
    if (key === this.key) return;
    this.key = key;
    const d = this.img.data;
    d.fill(0);
    const plot = (x, y, c, a = 1) => {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= WS || y >= WS) return;
      const i = (y * WS + x) * 4, k = d[i + 3] ? a : 1;
      d[i] += (c[0] - d[i]) * k; d[i + 1] += (c[1] - d[i + 1]) * k; d[i + 2] += (c[2] - d[i + 2]) * k; d[i + 3] = 255;
    };
    // a screen offset from the middle as a world direction, and back
    const toWorld = (ox, oy) => {
      const v = oy / squash;
      return [ox * cam.cos - v * cam.sin, ox * cam.sin + v * cam.cos];
    };
    const toScreen = (dx, dy) => {
      const sx = dx * cam.cos + dy * cam.sin, sy = (-dx * cam.sin + dy * cam.cos) * squash, l = Math.hypot(sx, sy) || 1;
      return [sx / l, sy / l];
    };
    const upwind = wind + Math.PI;
    const off = Math.abs(Math.atan2(Math.sin(heading - upwind), Math.cos(heading - upwind)));
    const irons = off < noGo, wedge = irons ? NOGO_HOT : NOGO;

    for (let y = 0; y < WS; y++) for (let x = 0; x < WS; x++) {
      const ox = x + 0.5 - WM, oy = y + 0.5 - WM, r = Math.hypot(ox, oy);
      const ux = ox / (r || 1), uy = oy / (r || 1), facing = ux * LIGHT[0] + uy * LIGHT[1];
      const bay = BAYER[(y & 3) * 4 + (x & 3)];
      let c = null, a = 1;
      if (r > W_OUT) { if (Math.hypot(ox - 1, oy - 2) < W_OUT) { c = C.ink; a = 0.3; } }
      else if (r > W_OUT - 1) c = C.ink;
      else if (r > W_FACE + 1) {
        // a rolled brass rim, lit from the top left
        const t = (r - W_FACE - 1) / (W_OUT - 2 - W_FACE);
        c = dither(BRASS, 0.55 - 0.6 * Math.cos(Math.PI * t) * facing, x, y);
      } else if (r > W_FACE) c = BRASS[0];
      else {
        c = dither(PAPER, 0.55 + (hash(x, y, 9) - 0.5) * 0.4, x, y);
        // the wedge: where the bow can't point, washed red from the rim in
        const [wx, wy] = toWorld(ox, oy);
        const da = Math.abs(Math.atan2(Math.sin(Math.atan2(wy, wx) - upwind), Math.cos(Math.atan2(wy, wx) - upwind)));
        if (r > W_FACE * 0.42 && da < noGo) c = wedge[bay < 0.5 ? 0 : 1];
        // the bezel's shadow on the face
        if (r > W_FACE - 3 && facing > 0 && facing * (r - (W_FACE - 3)) / 3 > bay) c = mix(c, C.ink, 0.3);
      }
      if (c) plot(x, y, c, a);
    }
    // the wedge's edges inked, and a gold pip where she points highest
    for (const s of [-1, 1]) {
      const e = toScreen(Math.cos(upwind + s * noGo), Math.sin(upwind + s * noGo));
      for (let k = W_FACE * 0.42; k <= W_FACE - 0.5; k += 0.5) plot(WM - 0.5 + e[0] * k, WM - 0.5 + e[1] * k, C.ink);
      const b = toScreen(Math.cos(upwind + s * best), Math.sin(upwind + s * best));
      const px = WM - 0.5 + b[0] * (W_FACE - 2), py = WM - 0.5 + b[1] * (W_FACE - 2);
      for (const [i, j, col] of [[0, 0, BRASS[5]], [1, 0, BRASS[3]], [0, 1, BRASS[3]], [1, 1, BRASS[1]], [-1, 0, C.ink], [2, 0, C.ink], [0, -1, C.ink], [1, -1, C.ink], [0, 2, C.ink], [1, 2, C.ink], [-1, 1, C.ink], [2, 1, C.ink]]) plot(px + i - 0.5, py + j - 0.5, col);
    }

    // the wind: a bold arrow across the face, fletched at the tail
    const u = toScreen(Math.cos(wind), Math.sin(wind)), n = [-u[1], u[0]];
    const at = (along, side) => [WM - 0.5 + u[0] * along + n[0] * side, WM - 0.5 + u[1] * along + n[1] * side];
    const halo = [], body = [];
    for (let k = -W_FACE + 3; k <= W_FACE - 6; k += 0.4) for (const sd of [-0.5, 0.5]) body.push(at(k, sd));
    for (let k = 0; k <= 6; k += 0.4) { const w = (6 - k) * 0.75; for (let sd = -w; sd <= w; sd += 0.4) body.push(at(W_FACE - 7 + k, sd)); }
    for (let k = 0; k <= 4; k += 0.4) for (const sd of [-1, 1]) for (let q = 1; q <= 3; q += 0.5) body.push(at(-W_FACE + 3 + k + q * 0.8, sd * q));
    const on = new Set(body.map(([x, y]) => Math.round(x) + ',' + Math.round(y)));
    for (const key2 of on) {
      const [x, y] = key2.split(',').map(Number);
      for (const [i, j] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!on.has((x + i) + ',' + (y + j))) halo.push([x + i, y + j]);
    }
    for (const [x, y] of halo) if (Math.hypot(x + 0.5 - WM, y + 0.5 - WM) < W_FACE) plot(x, y, C.paperHi);
    for (const key2 of on) { const [x, y] = key2.split(',').map(Number); plot(x, y, SEAINK); }

    // her hull at the middle, as she lies on the sea
    const hc = Math.cos(heading), hs = Math.sin(heading), L = 9.5, B = 3.6;
    const inHull = (x, y) => {
      const [wx, wy] = toWorld(x + 0.5 - WM, y + 0.5 - WM);
      const s = wx * hc + wy * hs, t = -wx * hs + wy * hc;
      if (s < -L || s > L) return 0;
      // a sharp bow, full in the middle, a square stern
      const w = s > 0 ? B * Math.pow(1 - s / L, 0.75) : s > -L * 0.85 ? B : B * 0.8;
      if (Math.abs(t) > w) return 0;
      return Math.abs(t) < w - 1.3 && s > -L + 1.3 && s < L - 3 ? 3 : t < 0 ? 2 : 1;   // 3: the deck
    };
    const R0 = 12;
    for (let y = WM - R0; y < WM + R0; y++) for (let x = WM - R0; x < WM + R0; x++) {
      const h = inHull(x, y);
      if (h) plot(x, y, HULL[h]);
      else if (inHull(x + 1, y) || inHull(x - 1, y) || inHull(x, y + 1) || inHull(x, y - 1)) plot(x, y, C.ink);
    }
    // her mast
    const m = toScreen(hc, hs);
    plot(WM - 0.5 + m[0], WM - 0.5 + m[1], C.ink);
    this.g.putImageData(this.img, 0, 0);
  }
}

// ---------------------------------------------------------------------------
// The ship's plan
// ---------------------------------------------------------------------------

const PW = 26, PH = 75;

/** A shipwright's plan of her, bow up, in ink and wash: the hull by its strength, water in the hold, masts, pumps, rudder, guns. */
export function drawShipPlan(canvas, p, t) {
  if (canvas.width !== PW) { canvas.width = PW; canvas.height = PH; }
  const pix = new Pix(PW, PH), cx = PW / 2, top = 2, bot = PH - 6, half = 7.5;
  // the hull's half-breadth along her length: a rounded bow, straight sides, a tucked-in stern
  const breadth = (y) => {
    const f = (y - top) / (bot - top);
    if (f < 0 || f > 1) return -1;
    if (f < 0.3) return half * Math.sqrt(f / 0.3) * (0.15 + 0.85 * Math.min(1, f / 0.3 + 0.2));
    if (f > 0.9) return half * (1 - (f - 0.9) * 2.2);
    return half;
  };
  const inside = (x, y) => { const b = breadth(y + 0.5); return b > 0 && Math.abs(x + 0.5 - cx) < b; };
  const wash = WASHES[level(p.hull, 60, 25)];
  const waterTop = bot - (bot - top) * Math.min(1, p.water / 100);
  for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
    if (!inside(x, y)) continue;
    const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
    if (edge) { pix.plot(x, y, C.ink); continue; }
    // deck planks run fore and aft; light from the upper left
    let c = mix(C.paperHi, wash, 0.75);
    if ((x - Math.round(cx)) % 3 === 0) c = mix(c, C.faded, 0.35);
    if (x + 0.5 > cx + half - 2.5 && BAYER[(y & 3) * 4 + (x & 3)] < 0.5) c = mix(c, C.ink, 0.25);
    if (y + 0.5 > waterTop) c = (y === Math.ceil(waterTop)) ? SEAHI : mix(SEA, c, (x + y) % 4 === 0 ? 0.25 : 0);
    pix.plot(x, y, c);
  }
  // guns along each side, outside the hull: ink when on their carriages, red when knocked off (port is +1, her left)
  for (const side of [1, -1]) {
    p.guns.forEach((a, i) => {
      const y = Math.round(top + (bot - top) * (0.5 - a / (p.half * 2) * 0.9));
      const x = side > 0 ? Math.floor(cx - breadth(y) - 1.5) : Math.ceil(cx + breadth(y) + 0.5);
      const c = p.gunsUp[side][i] ? C.ink : C.red;
      pix.plot(x, y, c); pix.plot(x + (side > 0 ? -1 : 1), y, c);
    });
  }
  // masts, fore to aft: a ring washed by the state of her canvas, a red cross for one gone over the side
  const n = p.mastNames.length;
  p.mastNames.forEach((m, i) => {
    const y = Math.round(top + (bot - top) * (0.26 + 0.48 * (n === 1 ? 0.35 : i / (n - 1))));
    const x = Math.round(cx - 0.5);
    const rigs = p.rigs.filter((r) => r.mast === m), hp = rigs.length ? rigs.reduce((a, r) => a + r.hp, 0) / rigs.length : 100;
    if (p.felled[m]) {
      for (let k = -2; k <= 2; k++) { pix.plot(x + k, y + k, C.red); pix.plot(x + k, y - k, C.red); }
    } else {
      pix.disc(x, y, 1.6, WASHES[level(hp, 70, 40)]);
      pix.ring(x, y, 2.2, C.ink);
    }
  });
  // the pumps beside the mainmast, the rudder below the stern
  const py = Math.round(top + (bot - top) * 0.6), px = Math.round(cx + 2.5);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) pix.plot(px + i, py + j, (i || j) ? C.ink : WASHES[level(p.pumpsHp, 70, 35)]);
  const rc = WASHES[level(p.rudderHp, 70, 35)];
  for (let j = 0; j < 5; j++) { pix.plot(Math.round(cx) - 1, bot + j, C.ink); pix.plot(Math.round(cx), bot + j, j < 4 ? rc : C.ink); pix.plot(Math.round(cx) + 1, bot + j, C.ink); }
  // fire on deck: pixels that flicker
  if (p.fire > 0) {
    const k = Math.min(1, p.fire * 2 + 0.25);
    for (let i = 0; i < 9; i++) {
      if (hash(i, Math.floor(t * 12), 4) > k) continue;
      const fx = Math.round(cx + (hash(i, 1, 9) - 0.5) * half * 1.4), fy = Math.round(top + (bot - top) * (0.25 + hash(i, 2, 9) * 0.5));
      pix.plot(fx, fy, FIRE[1]); pix.plot(fx, fy + 1, FIRE[0]); pix.plot(fx - 1, fy + 1, FIRE[0]); pix.plot(fx + 1, fy + 1, FIRE[0]);
    }
  }
  canvas.getContext('2d').putImageData(pix.img, 0, 0);
}
