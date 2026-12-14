/**
 * Life on the open sea: gulls wheeling, dolphins, flying fish, a turtle up for
 * air, a ray that leaps, and whales that blow and breach. Only the browser
 * sees it: nothing here is a rule of the game, and each player has their own.
 *
 * Every animal is modeled in three dimensions as a row of balls along its
 * spine plus a few flat fins, and painted here, a frame at a time, into a
 * sheet of small pictures that the renderer lays over the sea at the ships'
 * density (two texels to the art pixel). What is above the water is drawn
 * solid; what is under it only darkens the water, less the deeper it lies.
 * The water an animal throws about goes through fx.js, like a cannonball's.
 *
 * Lengths in here are in texels (half an art pixel) unless they say art px.
 */
import { SQUASH } from '../renderer.js';
import { GRAVITY } from '../sim/ship.js';

const KY = SQUASH, H = 0.5, TAU = Math.PI * 2, SHADOW_LEN = 0.62;
const rand = (a, b) => a + Math.random() * (b - a), pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const pk = (r, g, b) => ((255 << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const off = (p, v, k) => [p[0] + v[0] * k, p[1] + v[1] * k, p[2] + v[2] * k];
const mix = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const UP = [0, 0, 1];

// ---------------------------------------------------------------------------
// Painting solid bodies
// ---------------------------------------------------------------------------
export const SHEET_W = 1024, SHEET_H = 1024;

/**
 * How big each animal is drawn, against the size it was modeled at, so that they stand in proportion to the people on
 * the ships' decks (a man is about five art px, 1.75 m): each is scaled about its own middle (at the waterline, for
 * those in the water), the water it throws about with it. Not all the way to life: a gull or a flying fish at its
 * true size would be a speck, so the small ones stay a little big. Gulls fly higher (gullLift) to make up for it.
 */
export const SIZE = { gull: 2 / 3, dolphin: 0.55, whale: 0.75, turtle: 0.4, fish: 0.6, ray: 1, gullLift: 1.35 };
let LX = -0.5, LY = -0.35, LZ = 0.8;     // where the light comes from, as the camera sees it (set each frame from the sun)

function mkPal(back, flank, belly, o = {}) {
  const dk = (c, k) => pk(c[0] * k, c[1] * k, c[2] * k);
  return Object.assign({ b: pk(...back), f: pk(...flank), v: pk(...belly), bd: dk(back, 0.7), fd: dk(flank, 0.78), vd: dk(belly, 0.84),
    hi: pk(...back.map((c) => Math.min(255, c * 1.3 + 22))), t1: 0.18, t2: -0.28 }, o);
}
const flat = (c) => mkPal(c, c, c, { hi: pk(...c) });

/**
 * The painter: one sheet of pixels, with a depth for each, that every animal in
 * sight is painted into, each in a box of its own (open), so only as much of
 * the sheet as was used goes to the graphics card. Points and directions are
 * given in the world; the painter turns them to the camera.
 */
export class Painter {
  constructor() {
    this.px = new Uint32Array(SHEET_W * SHEET_H);
    this.bytes = new Uint8Array(this.px.buffer);
    this.zb = new Float32Array(SHEET_W * SHEET_H).fill(-1e9);
    this.rows = 0;
    this.sprites = [];
    this.ua = 0.6;            // how dark the animal being painted shows under the water
    this.air = false;         // painting a bird: no waterline
    this.on = false;          // the box now open is on the screen
    this._fr = { u: 0, l: [0, 0, 0], t: [0, 0, 0] };
    this.v = null;
  }

  /**
   * view: the camera in texels { cx, cy, cos, sin, m0, m1 (where it looks, on the screen), sw, sh (the screen) };
   * sun: the horizontal direction toward the sun; under, shadows: disc batches in art-pixel screen coordinates.
   */
  start(view, sun, under, shadows) {
    if (this.rows) { this.px.fill(0, 0, this.rows * SHEET_W); this.zb.fill(-1e9, 0, this.rows * SHEET_W); }
    this.rows = 0; this.sx = 0; this.sy = 0; this.shelf = 0;
    this.sprites = [];
    this.v = view; this.sun = sun; this.under = under; this.shadows = shadows;
    const l = nrm([sun.x * 0.6, sun.y * 0.6, 0.8]);
    LX = l[0] * view.cos + l[1] * view.sin; LY = -l[0] * view.sin + l[1] * view.cos; LZ = l[2];
    this.on = false; this.air = false; this.xf = null;
  }
  /** Where a point of the animal being painted is drawn: scaled about its middle by its size (xf: { c, k }), if it has one. */
  _at(p) { const f = this.xf; return f ? [f.c[0] + (p[0] - f.c[0]) * f.k, f.c[1] + (p[1] - f.c[1]) * f.k, f.c[2] + (p[2] - f.c[2]) * f.k] : p; }

  /** Begin an animal: a box on the sheet that holds these points and `pad` round them. False if none of it is in sight. */
  open(pts, pad, air = false) {
    this.air = air; this.on = false; this.lu = false; this.ls = false;
    const V = this.v;
    if (this.xf) { pts = pts.map((p) => this._at(p)); pad *= this.xf.k; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const p of pts) {
      const dx = p[0] - V.cx, dy = p[1] - V.cy, sx = V.m0 + dx * V.cos + dy * V.sin, sy = V.m1 + (-dx * V.sin + dy * V.cos) * KY - p[2];
      if (sx < x0) x0 = sx; if (sx > x1) x1 = sx; if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
    }
    x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad));
    x1 = Math.min(V.sw - 1, Math.ceil(x1 + pad)); y1 = Math.min(V.sh - 1, Math.ceil(y1 + pad));
    if (x1 < x0 || y1 < y0) return false;
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (w > SHEET_W) return false;
    if (this.sx + w > SHEET_W) { this.sy += this.shelf; this.sx = 0; this.shelf = 0; }
    if (this.sy + h > SHEET_H) return false;                 // the sheet is full: this one goes unpainted
    const ax = this.sx, ay = this.sy;
    this.sx += w; if (h > this.shelf) this.shelf = h; if (ay + h > this.rows) this.rows = ay + h;
    this.rx0 = x0; this.rx1 = x1; this.ry0 = y0; this.ry1 = y1; this.bx = ax - x0; this.by = ay - y0;
    this.sprites.push({ x: x0, y: y0, w, h, ax, ay, air });
    this.on = true;
    return true;
  }
  /** Begin an animal that is wholly under the water: nothing to paint, only its dark shape. */
  sunk() { this.air = false; this.on = false; this.lu = false; this.ls = false; }

  _dark(x, y, z, cx, cy, r, hz) {
    if (this.lu && Math.abs(x - this.lux) + Math.abs(y - this.luy) + Math.abs(z - this.luz) < 0.5 * r) return;
    this.lu = true; this.lux = x; this.luy = y; this.luz = z;
    const V = this.v; if (cx < -60 || cy < -60 || cx > V.sw + 60 || cy > V.sh + 60) return;
    const a = this.ua * Math.exp(hz * 0.09); if (a < 0.03) return;
    const q = Math.max(0.75, r * H);
    this.under.add(cx * H, cy * H, q, q, 0, 0, 0, a);
  }
  _shade(x, y, z, r) {
    if (this.ls && Math.abs(x - this.lsx) + Math.abs(y - this.lsy) + Math.abs(z - this.lsz) < 0.5 * r) return;
    this.ls = true; this.lsx = x; this.lsy = y; this.lsz = z;
    const V = this.v, dx = x - this.sun.x * z * SHADOW_LEN - V.cx, dy = y - this.sun.y * z * SHADOW_LEN - V.cy;
    const sx = V.m0 + dx * V.cos + dy * V.sin, sy = V.m1 + (-dx * V.sin + dy * V.cos) * KY;
    if (sx < -40 || sy < -40 || sx > V.sw + 40 || sy > V.sh + 40) return;
    const q = Math.max(0.8, r * H * 0.9);
    this.shadows.add(sx * H, sy * H, q, Math.max(0.6, q * KY), 1, 0, 0, 1);
  }

  /** A ball at a world point; d the way out of the animal's back there; pal how it is colored; fr its place along the spine. */
  ball(x, y, z, r, d, pal, fr) {
    const f = this.xf;
    if (f) { x = f.c[0] + (x - f.c[0]) * f.k; y = f.c[1] + (y - f.c[1]) * f.k; z = f.c[2] + (z - f.c[2]) * f.k; r *= f.k; }
    const V = this.v, dx = x - V.cx, dy = y - V.cy, vy = -dx * V.sin + dy * V.cos;
    const cx = V.m0 + dx * V.cos + dy * V.sin, cy = V.m1 + vy * KY - z;
    if (!this.air && z < 0.6 * r && this.ua > 0.02) this._dark(x, y, z, cx, cy, r, Math.min(0, z + 0.6 * r));
    if (z > 1.5) this._shade(x, y, z, r);
    if (!this.on) return;
    const x0 = Math.max(this.rx0, Math.ceil(cx - r - 0.5)), x1 = Math.min(this.rx1, Math.floor(cx + r - 0.5));
    const y0 = Math.max(this.ry0, Math.ceil(cy - r - 0.5)), y1 = Math.min(this.ry1, Math.floor(cy + r - 0.5));
    if (x1 < x0 || y1 < y0) return;
    const d0 = 0.8 * vy + 0.6 * z, inv = 1 / r, air = this.air, Z = this.zb, C = this.px;
    const dvx = d[0] * V.cos + d[1] * V.sin, dvy = -d[0] * V.sin + d[1] * V.cos, dvz = d[2];
    let frv = fr;
    if (pal.fn && fr && fr.l) {       // the pattern on her skin is laid out along her own length and breadth
      frv = this._fr; frv.u = fr.u;
      frv.l[0] = fr.l[0] * V.cos + fr.l[1] * V.sin; frv.l[1] = -fr.l[0] * V.sin + fr.l[1] * V.cos; frv.l[2] = fr.l[2];
      frv.t[0] = fr.t[0] * V.cos + fr.t[1] * V.sin; frv.t[1] = -fr.t[0] * V.sin + fr.t[1] * V.cos; frv.t[2] = fr.t[2];
    }
    for (let py = y0; py <= y1; py++) {
      const b = (py + 0.5 - cy) * inv, row = (py + this.by) * SHEET_W + this.bx;
      for (let px = x0; px <= x1; px++) {
        const a = (px + 0.5 - cx) * inv, q = 1 - a * a - b * b; if (q < 0) continue;
        const c = Math.sqrt(q), nz = -0.8 * b + 0.6 * c, i = row + px;
        if (!air && z + r * nz <= 0) continue;                    // under the water
        const dep = d0 + r * c; if (dep <= Z[i]) continue; Z[i] = dep;
        const ny = 0.6 * b + 0.8 * c, sh = a * dvx + ny * dvy + nz * dvz;
        let col;
        if (pal.fn) col = pal.fn(a, ny, nz, sh, c, frv);
        else if (sh > pal.t1) col = c < 0.33 ? pal.bd : a * LX + ny * LY + nz * LZ > 0.9 ? pal.hi : pal.b;
        else if (sh > pal.t2) col = c < 0.3 ? pal.fd : pal.f;
        else col = c < 0.3 ? pal.vd : pal.v;
        C[i] = col;
      }
    }
  }
  cone(A, B, rA, rB, d, pal, fr) {
    const n = Math.max(1, Math.ceil(dist(A, B) / 0.8));
    for (let i = 0; i <= n; i++) { const k = i / n; this.ball(lerp(A[0], B[0], k), lerp(A[1], B[1], k), lerp(A[2], B[2], k), lerp(rA, rB, k), d, pal, fr); }
  }
  tube(pts, rad, fr, pal) { for (let i = 0; i < pts.length; i++) this.ball(pts[i][0], pts[i][1], pts[i][2], rad[i], fr[i].d, pal, fr[i]); }

  /** A flat fin: one color seen from the side `hint` points to (its top), another from beneath. */
  tri(A, B, C, cTop, cBot, hint) {
    if (this.xf) { A = this._at(A); B = this._at(B); C = this._at(C); }
    const V = this.v, cs = V.cos, sn = V.sin;
    const ax0 = A[0] - V.cx, ay0 = A[1] - V.cy, bx0 = B[0] - V.cx, by0 = B[1] - V.cy, cx0 = C[0] - V.cx, cy0 = C[1] - V.cy;
    const avx = ax0 * cs + ay0 * sn, avy = -ax0 * sn + ay0 * cs, bvx = bx0 * cs + by0 * sn, bvy = -bx0 * sn + by0 * cs, cvx = cx0 * cs + cy0 * sn, cvy = -cx0 * sn + cy0 * cs;
    const az = A[2], bz = B[2], cz = C[2];
    const ax = V.m0 + avx, ay = V.m1 + avy * KY - az, bx = V.m0 + bvx, by = V.m1 + bvy * KY - bz, cx = V.m0 + cvx, cy = V.m1 + cvy * KY - cz;
    const zm = (az + bz + cz) / 3, e = Math.max(Math.hypot(bx - ax, by - ay), Math.hypot(cx - bx, cy - by), Math.hypot(ax - cx, ay - cy)) * 0.3;
    if (!this.air && this.ua > 0.02 && Math.min(az, bz, cz) < 0) this._dark((A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, zm, (ax + bx + cx) / 3, (ay + by + cy) / 3, Math.max(1.5, e), Math.min(0, zm));
    if (zm > 1.5) this._shade((A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, zm, Math.max(1.5, e));
    if (!this.on) return;
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(area) < 0.05) return;
    const x0 = Math.max(this.rx0, Math.floor(Math.min(ax, bx, cx))), x1 = Math.min(this.rx1, Math.ceil(Math.max(ax, bx, cx)));
    const y0 = Math.max(this.ry0, Math.floor(Math.min(ay, by, cy))), y1 = Math.min(this.ry1, Math.ceil(Math.max(ay, by, cy)));
    if (x1 < x0 || y1 < y0) return;
    // which face is turned to the eye
    let nx = (bvy - avy) * (cz - az) - (bz - az) * (cvy - avy), ny = (bz - az) * (cvx - avx) - (bvx - avx) * (cz - az), nz = (bvx - avx) * (cvy - avy) - (bvy - avy) * (cvx - avx);
    if (hint) { const hx = hint[0] * cs + hint[1] * sn, hy = -hint[0] * sn + hint[1] * cs; if (nx * hx + ny * hy + nz * hint[2] < 0) { nx = -nx; ny = -ny; nz = -nz; } }
    const col = ny * 0.8 + nz * 0.6 > 0 ? cTop : cBot, air = this.air, Z = this.zb, P = this.px, ia = 1 / area;
    for (let py = y0; py <= y1; py++) {
      const fy = py + 0.5, row = (py + this.by) * SHEET_W + this.bx;
      for (let px = x0; px <= x1; px++) {
        const fx = px + 0.5;
        const w1 = ((fx - ax) * (cy - ay) - (cx - ax) * (fy - ay)) * ia, w2 = ((bx - ax) * (fy - ay) - (fx - ax) * (by - ay)) * ia, w0 = 1 - w1 - w2;
        if (w0 < -0.03 || w1 < -0.03 || w2 < -0.03) continue;
        const z = w0 * az + w1 * bz + w2 * cz; if (!air && z <= 0) continue;
        const i = row + px, dep = 0.8 * (w0 * avy + w1 * bvy + w2 * cvy) + 0.6 * z + 0.5; if (dep <= Z[i]) continue;
        Z[i] = dep; P[i] = col;
      }
    }
  }
}

// the directions along a spine: toward the head, out of the back, and out of one side
function frames(pts, up) {
  const n = pts.length, out = []; let last = UP;
  for (let i = 0; i < n; i++) {
    const t = nrm(sub(pts[Math.max(0, i - 1)], pts[Math.min(n - 1, i + 1)]));
    let d = sub(up, mul(t, dot(up, t))); d = Math.hypot(d[0], d[1], d[2]) < 1e-3 ? last : nrm(d); last = d;
    out.push({ t, d, l: cross(t, d), u: i / (n - 1) });
  }
  return out;
}
// a path sampled ahead of time, so a body can be laid along it: head here, the rest the same way a little behind
function table(fn, t0, t1, dt) {
  const P = [], S = [0];
  for (let t = t0, k = 0; t <= t1; t += dt, k++) { P.push(fn(t)); if (k) S.push(S[k - 1] + dist(P[k], P[k - 1])); }
  return {
    arcAt(t) { const f = clamp((t - t0) / dt, 0, P.length - 1.001), i = f | 0; return S[i] + (S[i + 1] - S[i]) * (f - i); },
    at(arc) {
      if (arc <= 0) return P[0].slice(); if (arc >= S[S.length - 1]) return P[P.length - 1].slice();
      let lo = 0, hi = S.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= arc) lo = m; else hi = m; }
      return mix(P[lo], P[hi], (arc - S[lo]) / (S[hi] - S[lo] || 1));
    },
  };
}
const profile = (tab) => (u) => { for (let i = 1; i < tab.length; i++) if (u <= tab[i][0]) return lerp(tab[i - 1][1], tab[i][1], (u - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0])); return tab[tab.length - 1][1]; };

// ---------------------------------------------------------------------------
// Water thrown about: drops, foam, rings, gouts of white water, a whale's breath.
// All but the rings are fx.js's own, so they look and fall as a cannonball's do.
// ---------------------------------------------------------------------------
const RT = Array.from({ length: 256 }, Math.random);
class Wet {
  constructor(fx, sound) {
    this.rings = []; this.spouts = []; this.wind = { x: 0, y: 0 };
    const foam = (x, y, r0, r1, life, k) => fx.foam.push({ x: x * H, y: y * H, vx: 0, vy: 0, r0, r1, life, age: 0, k });
    this.drop = (x, y, z, vx, vy, vz, big) => fx.drop(x * H, y * H, z * H, vx * H, vy * H, vz * H, big ? rand(0.55, 0.85) : rand(0.3, 0.5));
    this.fleck = (x, y, life) => foam(x, y, 0.4, rand(0.8, 1.5), life, 0.6);
    this.churn = (x, y, r, n, l0, l1) => { for (let i = Math.ceil(n * 0.5); i > 0; i--) { const a = rand(0, TAU), d = Math.sqrt(Math.random()) * r; foam(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.5, rand(1, 2.2), rand(l0, l1), 0.7); } };
    this.ring = (x, y, o = {}) => { this.rings.push({ x, y, r: o.r0 || 2, v: o.v || 14, life: -(o.delay || 0), max: o.life || 1.4, a: o.a || 0.5, seed: (Math.random() * 256) | 0, segs: 6 + ((Math.random() * 6) | 0) }); };
    // a breath of mist: it goes straight up, hangs, and drifts a little way down the wind
    this.mist = (x, y, z, vx, vy, vz, life) => fx.mist(x * H, y * H, z * H, vx * H + this.wind.x * 5, vy * H + this.wind.y * 5, vz * H * 0.62, rand(0.5, 1.0), life);
    // a gout of white water `h` high and `w` wide, after a moment's `delay`
    this.spout = (x, y, h, T, w, delay = 0) => { this.spouts.push({ x, y, h, w, t: delay }); };
    this.say = sound ? (name, x, y, o) => sound(name, x * H, y * H, o) : () => {};
    this._jet = (q) => {
      const ha = q.h * H, vz = Math.sqrt(2 * GRAVITY * ha), r = Math.max(0.55, q.w * H * 0.5), x = q.x * H, y = q.y * H, T = (2 * vz) / GRAVITY + 0.1;
      fx.mist(x, y, 0.3, rand(-1, 1), rand(-1, 1), vz, r, T, true);
      if (ha > 2.5) fx.mist(x + rand(-0.5, 0.5), y + rand(-0.5, 0.5), 0.3, rand(-1.5, 1.5), rand(-1.5, 1.5), vz * 0.75, r * 1.25, T, true);
      if (ha > 6) fx.mist(x + rand(-1, 1), y + rand(-1, 1), 0.3, rand(-2, 2), rand(-2, 2), vz * 0.5, r * 1.5, T, true);
      this.churn(q.x, q.y, q.w, Math.ceil(q.w * 0.8), 0.5, 1.8);
    };
  }
  clear() { this.rings.length = 0; this.spouts.length = 0; }
  update(dt) {
    for (let i = this.spouts.length - 1; i >= 0; i--) { const q = this.spouts[i]; if ((q.t -= dt) <= 0) { this._jet(q); this.spouts.splice(i, 1); } }
    for (let i = this.rings.length - 1; i >= 0; i--) { const q = this.rings[i]; q.life += dt; if (q.life > 0) { q.r += q.v * dt; q.v *= Math.exp(-0.45 * dt); } if (q.life >= q.max) this.rings.splice(i, 1); }
  }
  /** The rings spreading on the water: broken circles of foam. */
  draw(renderer, cam, foam) {
    const W = renderer.w, Hh = renderer.h;
    for (const q of this.rings) {
      if (q.life < 0) continue;
      const ra = q.r * H, [mx, my] = renderer.project(cam, q.x * H, q.y * H);
      if (mx < -ra - 4 || my < -ra - 4 || mx > W + ra + 4 || my > Hh + ra + 4) continue;
      const p = q.life / q.max, a = Math.min(1, q.a * 1.5) * (1 - p) * (1 - p * 0.4), n = Math.max(10, Math.round(ra * 2.4));
      for (let k = 0; k < n; k++) {
        const u = k / n; if (RT[(q.seed + ((u * q.segs) | 0) * 7) & 255] < 0.3) continue;
        const [x, y] = renderer.project(cam, q.x * H + Math.cos(u * TAU) * ra, q.y * H + Math.sin(u * TAU) * ra);
        foam.add(x, y, 0.75, 0.75 * KY, 0, a, 0, 1);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// The animals. Each is made at a place on the water (tr: x, y in texels, h its
// heading) and then looks after itself: update(dt, env) is false when it has gone.
// ---------------------------------------------------------------------------

/**
 * The water effects (wet) as an animal of a size (xf: { c, k }) throws them about: where they are scaled about its
 * middle as its body is, their sizes with it, and the drops thrown up only as high.
 */
function scaledWet(wet, xf) {
  const X = (v, i) => xf.c[i] + (v - xf.c[i]) * xf.k, sq = () => Math.sqrt(xf.k);
  return {
    say: wet.say,
    ring: (x, y, o = {}) => wet.ring(X(x, 0), X(y, 1), { ...o, r0: (o.r0 || 2) * xf.k, v: (o.v || 14) * xf.k }),
    churn: (x, y, r, n, l0, l1) => wet.churn(X(x, 0), X(y, 1), r * xf.k, Math.max(1, Math.round(n * xf.k)), l0, l1),
    spout: (x, y, h, T, w, delay) => wet.spout(X(x, 0), X(y, 1), h * xf.k, T, w * xf.k, delay),
    drop: (x, y, z, vx, vy, vz, big) => wet.drop(X(x, 0), X(y, 1), X(z, 2), vx * sq(), vy * sq(), vz * sq(), big),
    fleck: (x, y, life) => wet.fleck(X(x, 0), X(y, 1), life),
    mist: (x, y, z, vx, vy, vz, life) => wet.mist(X(x, 0), X(y, 1), X(z, 2), vx * sq(), vy * sq(), vz * sq(), life),
  };
}

// ---- dolphins ----
const DOLPHIN = mkPal([56, 72, 92], [116, 136, 154], [216, 224, 228]), DOLFIN = pk(48, 62, 80), DOLEDGE = flat([48, 62, 80]);
const dolR = profile([[0, 1.0], [0.09, 1.25], [0.2, 3.5], [0.38, 4.2], [0.6, 3.4], [0.82, 1.8], [0.93, 1.1], [1, 0.95]]);
/** Height against time for a run of leaps: each a true arc through the air, joined by short curving dives. */
export function leapCurve(hs) {
  const G = 95, B = 240, D0 = -8, D1 = -11, w0 = 0.5, w1 = 0.6, vz = hs.map((h) => Math.sqrt(2 * G * h)), segs = [];
  const herm = (p0, m0, p1, m1, w) => (s) => { const s2 = s * s, s3 = s2 * s; return p0 * (2 * s3 - 3 * s2 + 1) + w * m0 * (s3 - 2 * s2 + s) + p1 * (3 * s2 - 2 * s3) + w * m1 * (s3 - s2); };
  segs.push({ t0: -w0, w: w0, f: herm(D0, 0, 0, vz[0], w0) });
  let t = 0;
  for (let k = 0; k < hs.length; k++) {
    const T = (2 * vz[k]) / G, v = vz[k]; segs.push({ t0: t, w: T, f: (s) => v * s * T - (G * s * s * T * T) / 2 }); t += T;
    if (k < hs.length - 1) { const w = (vz[k] + vz[k + 1]) / B; segs.push({ t0: t, w, f: herm(0, -vz[k], 0, vz[k + 1], w) }); t += w; }
  }
  segs.push({ t0: t, w: w1, f: herm(0, -vz[hs.length - 1], D1, 0, w1) });
  const T = t + w1;
  return { T, z(tt) { if (tt <= -w0) return D0; if (tt >= T) return D1; for (const s of segs) if (tt < s.t0 + s.w) return s.f((tt - s.t0) / s.w); return D1; } };
}
function Dolphin(x0, y0, h, v, hs, delay, wet0w) {
  const xf = { c: [x0, y0, 0], k: SIZE.dolphin }, wet = scaledWet(wet0w, xf), { ring, churn, spout, drop, fleck } = wet;
  const cur = leapCurve(hs), ch = Math.cos(h), sh = Math.sin(h), L = 30, n = 30;
  const tb = table((t) => [x0 + ch * v * t, y0 + sh * v * t, cur.z(t)], -1.9 - delay, cur.T + 1.5, 1 / 120);
  const rad = Array.from({ length: n + 1 }, (_, i) => dolR(i / n));
  let tau = -1.1 - delay, pts = null, fr = null, was = false, wasTail = false, wet0 = 0;
  return {
    head: () => (pts ? pts[0] : [x0, y0, -8]),
    waiting: () => tau < -0.35,
    update(dt) {
      tau += dt; if (tau > cur.T + 1.1) return false;
      const aH = tb.arcAt(tau);
      pts = []; for (let i = 0; i <= n; i++) pts.push(tb.at(aH - (i * L) / n));
      fr = frames(pts, UP);
      for (let i = 0; i <= n; i++) { const u = i / n; pts[i] = off(pts[i], fr[i].d, 1.5 * u * u * Math.sin(tau * 13 - u * 3.2)); }     // the beat of her tail
      fr = frames(pts, UP);
      xf.c = [pts[n >> 1][0], pts[n >> 1][1], 0];
      if (tau < -0.5 || tau > cur.T + 0.3) return true;
      const air = pts[0][2] > 0, tailAir = pts[n][2] > 0, hx = pts[0][0], hy = pts[0][1];
      if (air && !was) {             // her beak breaks the water
        ring(hx, hy, { r0: 2, v: 15, life: 1.1 }); churn(hx, hy, 4, 6, 0.3, 0.8); wet0 = 0.45; spout(hx, hy, rand(3, 5), 0.35, 3);
        for (let i = 0; i < 8; i++) drop(hx + rand(-2, 2), hy + rand(-2, 2), 1, ch * rand(5, 35) + rand(-12, 12), sh * rand(5, 35) + rand(-12, 12), rand(30, 62));
      }
      if (!air && was) {             // and goes back in
        ring(hx, hy, { r0: 3, v: 17, life: 1.3 }); ring(hx, hy, { r0: 2, v: 11, life: 1.5, delay: 0.25, a: 0.4 }); churn(hx, hy, 6, 14, 0.4, 1.3);
        for (let i = 0; i < 3; i++) spout(hx + rand(-4, 4), hy + rand(-3, 3), rand(4, 8), rand(0.35, 0.55), 3, i * 0.05);
        for (let i = 0; i < 9; i++) drop(hx + rand(-2, 2), hy + rand(-2, 2), 1, ch * rand(10, 55) + rand(-18, 18), sh * rand(10, 55) + rand(-18, 18), rand(25, 68));
        wet.say('splash', hx, hy, { vol: 0.22, rate: rand(1.25, 1.5), range: 240, voices: 3 });
      }
      if (!tailAir && wasTail) { const p = pts[n]; churn(p[0], p[1], 4, 6, 0.3, 0.9); for (let i = 0; i < 5; i++) drop(p[0], p[1], 1, rand(-14, 14), rand(-14, 14), rand(20, 45)); }
      was = air; wasTail = tailAir;
      for (let i = 0; i < n; i++) if (pts[i][2] > 0 !== pts[i + 1][2] > 0) {       // foam where she passes through the surface
        const k = pts[i][2] / (pts[i][2] - pts[i + 1][2]), cx = lerp(pts[i][0], pts[i + 1][0], k), cy = lerp(pts[i][1], pts[i + 1][1], k);
        if (Math.random() < dt * 50) fleck(cx + rand(-3, 3), cy + rand(-3, 3), rand(0.35, 0.9));
        if (Math.random() < dt * 20) drop(cx, cy, 1, ch * rand(0, 22) + rand(-10, 10), sh * rand(0, 22) + rand(-10, 10), rand(16, 40));
      }
      if ((wet0 -= dt) > 0) for (let k = 0; k < 2; k++) {       // water streaming off her
        const i = (Math.random() * n) | 0, p = pts[i]; if (p[2] > 2 && Math.random() < dt * 60) drop(p[0], p[1], p[2] - rad[i] * 0.5, ch * v * 0.4 + rand(-6, 6), sh * v * 0.4 + rand(-6, 6), rand(-5, 12));
      }
      return true;
    },
    draw(G) {
      if (!pts) return;
      G.ua = 0.6 * smooth(-1.1, -0.5, tau) * (1 - smooth(cur.T + 0.2, cur.T + 1.0, tau));
      let top = -1e9; for (let i = 0; i <= n; i += 3) top = Math.max(top, pts[i][2]);
      G.xf = xf;
      if (top < -6) G.sunk(); else G.open(pts, 9);
      G.tube(pts, rad, fr, DOLPHIN);
      const f1 = 13, f2 = 17, a = off(pts[f1], fr[f1].d, rad[f1] * 0.7), b = off(pts[f2], fr[f2].d, rad[f2] * 0.7), tip = off(off(pts[f2], fr[f2].d, rad[f2] + 4.8), fr[f2].t, -2.2);
      G.tri(a, tip, b, DOLFIN, DOLFIN); G.cone(a, tip, 0.8, 0.6, fr[f1].d, DOLEDGE);
      for (const s of [1, -1]) {       // flippers
        const i = 9, q = fr[i], root = off(off(pts[i], q.l, s * rad[i] * 0.75), q.d, -rad[i] * 0.45), end = off(off(off(root, q.l, s * 3.6), q.t, -4.2), q.d, -2.4);
        G.tri(off(root, q.t, 1.6), end, off(root, q.t, -1.6), DOLFIN, DOLFIN);
      }
      const e = fr[n], E = pts[n], R0 = pts[n - 2], notch = off(E, e.t, -1.2);      // flukes
      for (const s of [1, -1]) { const tp = off(off(E, e.l, s * 5.6), e.t, -3.4); G.tri(R0, tp, notch, DOLFIN, DOLFIN); G.cone(R0, tp, 0.8, 0.6, e.d, DOLEDGE); }
    },
  };
}
/** A pod of two to four, a little apart, leaping one after another. o.v: their speed (to keep pace with a ship). */
function Dolphins(tr, wet, o = {}) {
  const n = o.n || pick([2, 3, 3, 4]), v = o.v || rand(70, 86), ch = Math.cos(tr.h), sh = Math.sin(tr.h);
  let list = [];
  for (let i = 0; i < n; i++) {
    const back = i ? i * rand(15, 24) : 0, side = i ? (i % 2 ? 1 : -1) * rand(14, 26) : 0;
    const hs = Array.from({ length: pick([3, 4]) }, () => (Math.random() < 0.18 ? rand(1.5, 3) : rand(8, 17)));
    list.push(Dolphin(tr.x - ch * back - sh * side, tr.y - sh * back + ch * side, tr.h + rand(-0.04, 0.04), v * rand(0.97, 1.03), hs, i * rand(0.12, 0.4), wet));
  }
  return {
    pos: () => list[0].head(),
    update(dt) { list = list.filter((d) => d.update(dt)); return list.length > 0; },
    draw(G) { for (const d of list) d.draw(G); },
    flee() { list = list.filter((d) => !d.waiting()); return !list.length; },       // those still under the water turn away
  };
}

// ---- the humpback ----
const WHALE = mkPal([42, 52, 64], [70, 82, 96], [206, 212, 216]); WHALE.vg = pk(140, 150, 158);
WHALE.fn = (a, ny, nz, sh, c, fr) => {
  if (sh > 0.12) return c < 0.33 ? WHALE.bd : a * LX + ny * LY + nz * LZ > 0.9 ? WHALE.hi : WHALE.b;
  if (sh > -0.3 || fr.u > 0.56) return c < 0.3 ? WHALE.fd : WHALE.f;                     // behind the throat her belly is gray
  return (((a * fr.l[0] + ny * fr.l[1] + nz * fr.l[2]) * 7 + 20) | 0) & 1 ? WHALE.v : WHALE.vg;      // the grooves of her throat
};
const WH_DARK = pk(40, 50, 62), WH_UNDER = pk(208, 214, 218), WH_WHITE = pk(232, 236, 238), WH_FLIP = pk(92, 104, 118);
const WH_EDGE = flat([40, 50, 62]), WH_ROD = flat([150, 160, 170]);
const whaleR = profile([[0, 3.2], [0.04, 6], [0.1, 8.6], [0.2, 10.6], [0.33, 11.5], [0.5, 10.4], [0.65, 8], [0.8, 5], [0.9, 3.3], [1, 2.4]]);
function whaleParts(G, pts, rad, fr, n, splay) {
  G.tube(pts, rad, fr, WHALE);
  const i1 = Math.round(0.62 * n), i2 = Math.round(0.7 * n);            // the small fin far down her back
  const a = off(pts[i1], fr[i1].d, rad[i1] * 0.85), b = off(pts[i2], fr[i2].d, rad[i2] * 0.85), tip = off(off(pts[i2], fr[i2].d, rad[i2] + 4.5), fr[i2].t, -1);
  G.tri(a, tip, b, WH_DARK, WH_DARK); G.cone(a, tip, 1, 0.7, fr[i1].d, WH_EDGE);
  const k = Math.round(0.27 * n), q = fr[k];                             // her flippers: dark above, white beneath
  for (const s of [1, -1]) {
    const root = off(off(pts[k], q.l, s * rad[k] * 0.85), q.d, -rad[k] * 0.35);
    const dir = nrm(add(add(mul(q.l, s * (0.3 + 0.7 * splay)), mul(q.t, -(0.92 - 0.75 * splay))), mul(q.d, -0.28 + 0.4 * splay)));
    const c = nrm(cross(q.d, dir)), mid = off(root, dir, 13), end = off(root, dir, 23);
    const a0 = off(root, c, 2.7), b0 = off(root, c, -2.7), a1 = off(mid, c, 2.3), b1 = off(mid, c, -2.3), a2 = off(end, c, 0.9), b2 = off(end, c, -0.9);
    G.tri(a0, a1, b0, WH_FLIP, WH_WHITE, q.d); G.tri(b0, a1, b1, WH_FLIP, WH_WHITE, q.d); G.tri(a1, a2, b1, WH_FLIP, WH_WHITE, q.d); G.tri(b1, a2, b2, WH_FLIP, WH_WHITE, q.d);
    G.cone(a0, a2, 0.9, 0.6, q.d, WH_ROD);
  }
  const e = fr[n], E = pts[n], R0 = pts[n - 4], notch = off(E, e.t, -2);  // flukes: dark above, pale beneath
  for (const s of [1, -1]) {
    const tp = off(off(E, e.l, s * 17), e.t, -7.5), md = off(off(E, e.l, s * 8.5), e.t, -9.5);
    G.tri(R0, tp, md, WH_DARK, WH_UNDER, e.d); G.tri(R0, md, notch, WH_DARK, WH_UNDER, e.d); G.cone(R0, tp, 1.3, 0.8, e.d, WH_EDGE);
  }
}
function waterline(wet, pts, rad, fr, n, dt, rate) {        // foam along the edge of whatever of her back is out
  for (let k = 0; k < 3; k++) {
    const i = (Math.random() * n) | 0, p = pts[i], r = rad[i]; if (p[2] + r < 0.8 || p[2] > r || Math.random() > dt * rate) continue;
    const hw = Math.sqrt(Math.max(0, r * r - p[2] * p[2])), s = pick([1, -1]); wet.fleck(p[0] + fr[i].l[0] * s * hw + rand(-1.5, 1.5), p[1] + fr[i].l[1] * s * hw + rand(-1.5, 1.5), rand(0.5, 1.4));
  }
}
/** She comes up to breathe and rolls her back through the surface; the second time she arches high, lifts her flukes and goes down. */
function WhaleBlow(tr, wet0w) {
  const xf = { c: [tr.x, tr.y, 0], k: SIZE.whale }, wet = scaledWet(wet0w, xf), { ring, churn, spout, drop, mist } = wet;
  const L = 112, n = 75, v = 36, A1 = 62, A2 = 236, ch = Math.cos(tr.h), sh = Math.sin(tr.h);
  const Zb = (u) => {
    let z = -17; const q1 = (u - A1) / 62;
    if (Math.abs(q1) < 1) z += 12.5 * Math.pow(Math.cos((q1 * Math.PI) / 2), 2);
    if (u > A2 - 62 && u <= A2) z += 15 * Math.pow(Math.cos((((u - A2) / 62) * Math.PI) / 2), 2);
    if (u > A2) { const q = u - A2; z += 15 - (q < 50 ? 0.02 * q * q : 50 + 2 * (q - 50)); }
    return z;
  };
  const tb = table((u) => [u, 0, Zb(u)], -L - 40, A2 + 330, 1), a0 = tb.arcAt(-14), rad = Array.from({ length: n + 1 }, (_, i) => whaleR(i / n));
  let t = 0, pts = null, fr = null, stage = 0, blow = 0, puffs = 0, up = false, endT = 0;
  return {
    pos: () => (pts ? pts[20] : [tr.x, tr.y, -17]),
    update(dt) {
      t += dt; const aH = a0 + v * t, raw = [];
      for (let i = 0; i <= n; i++) {
        const s = (i * L) / n, q = tb.at(aH - s), lw = (q[0] - (A2 - 4)) / 50;
        raw.push([tr.x + ch * q[0], tr.y + sh * q[0], q[2] + (Math.abs(lw) < 1 ? 25 * Math.pow(s / L, 3) * Math.pow(Math.cos((lw * Math.PI) / 2), 2) : 0)]);     // her tail lifts as she goes over
      }
      pts = [raw[0]]; for (let i = 1; i <= n; i++) pts.push(off(pts[i - 1], nrm(sub(raw[i], pts[i - 1])), L / n));
      fr = frames(pts, UP);
      xf.c = [pts[n >> 1][0], pts[n >> 1][1], 0];
      const ib = Math.round(0.16 * n), bh = pts[ib], top = bh[2] + rad[ib];
      if ((stage === 0 || stage === 2) && top > 1.6) {
        stage++; blow = 0.42; ring(bh[0], bh[1], { r0: 6, v: 10, life: 3.2, a: 0.42 }); ring(bh[0], bh[1], { r0: 4, v: 8, life: 3.4, a: 0.36, delay: 0.9 });
      }
      if (stage === 1 && top < -2) stage = 2;
      if ((blow -= dt) > 0) for (puffs += dt * 230; puffs >= 1; puffs--) {        // her breath: straight up, then drifting off down the wind
        const s = pick([1, -1]) * rand(3, 15), q = fr[ib];
        mist(bh[0] + rand(-1, 1), bh[1] + rand(-1, 1), Math.max(1, top), ch * v * 0.4 + q.l[0] * s + rand(-7, 7), sh * v * 0.4 + q.l[1] * s + rand(-7, 7), rand(55, 105), rand(1.5, 3.1));
      }
      waterline(wet, pts, rad, fr, n, dt, 9);
      const tail = pts[n];
      if (tail[2] > 5) { up = true; for (let k = 0; k < 2; k++) if (Math.random() < dt * 28) { const s = rand(-16, 16), e = fr[n]; drop(tail[0] + e.l[0] * s - e.t[0] * 7, tail[1] + e.l[1] * s - e.t[1] * 7, tail[2] - e.t[2] * 7, rand(-4, 4), rand(-4, 4), rand(-12, 4)); } }
      if (up && tail[2] < -1 && !endT) {
        endT = t; ring(tail[0], tail[1], { r0: 8, v: 13, life: 3.6, a: 0.5 }); ring(tail[0], tail[1], { r0: 5, v: 9, life: 4, a: 0.4, delay: 0.8 }); churn(tail[0], tail[1], 13, 34, 0.8, 2.6);
        for (let k = 0; k < 7; k++) spout(tail[0] + rand(-12, 12), tail[1] + rand(-7, 7), rand(5, 11), rand(0.5, 0.9), 4, rand(0, 0.15));
        for (let k = 0; k < 14; k++) drop(tail[0] + rand(-8, 8), tail[1] + rand(-5, 5), 1, rand(-16, 16), rand(-16, 16), rand(25, 60));
        wet.say('splash', tail[0], tail[1], { vol: 0.3, rate: 0.9, range: 320, voices: 3 });
      }
      return !endT || t < endT + 1.4;
    },
    draw(G) {
      if (!pts) return;
      G.ua = 0.62 * smooth(0, 1.6, t) * (endT ? 1 - smooth(endT + 0.3, endT + 1.3, t) : 1);
      let top = -1e9; for (let i = 0; i <= n; i += 4) top = Math.max(top, pts[i][2] + rad[i]);
      G.xf = xf;
      if (top < -4) G.sunk(); else G.open(pts, 28);
      whaleParts(G, pts, rad, fr, n, 0.1 + 0.05 * Math.sin(t * 1.3));
    },
    flee() { return stage === 0 && (!pts || pts[Math.round(0.16 * n)][2] + rad[Math.round(0.16 * n)] < -3); },      // not up yet: she stays down
  };
}
/** She comes out nose first, most of her length, turns onto her back in the air with her flippers flung wide, and falls. */
function WhaleBreach(tr, wet0w, viewAngle = 0) {
  const xf = { c: [tr.x, tr.y, 0], k: SIZE.whale }, wet = scaledWet(wet0w, xf), { ring, churn, spout, drop, mist } = wet;
  const L = 108, n = 72, G0 = 85, ch = Math.cos(tr.h), sh = Math.sin(tr.h), rad = Array.from({ length: n + 1 }, (_, i) => whaleR(i / n));
  let t = 0, z = -62, vz = 121, u = 0, vu = 24, landed = 0, out = false, jet = 0, pts = null, fr = null;
  const sgn = Math.sign(Math.cos(tr.h - viewAngle)) || pick([1, -1]);           // roll so that her pale belly turns to the eye
  return {
    pos: () => [tr.x + ch * u, tr.y + sh * u, z],
    update(dt) {
      t += dt;
      if (!landed) { vz -= G0 * dt; z += vz * dt; u += vu * dt; } else { vz = vz * Math.exp(-3 * dt) - 48 * dt; z = Math.max(-30, z + vz * dt); vu *= Math.exp(-2.5 * dt); u += vu * dt; }
      const th = 1.2 - 1.08 * Math.pow(clamp((t - 0.55) / 1.5, 0, 1), 1.8), ro = sgn * 2.0 * smooth(0.4, 1.9, t), arch = 6 * smooth(0.5, 1.6, t);
      const ax = [ch * Math.cos(th), sh * Math.cos(th), Math.sin(th)], d0 = nrm(sub(UP, mul(ax, ax[2]))), l0 = cross(ax, d0), dd = add(mul(d0, Math.cos(ro)), mul(l0, Math.sin(ro)));
      const cm = [tr.x + ch * u, tr.y + sh * u, z];
      pts = []; for (let i = 0; i <= n; i++) { const s = (i * L) / n, k = (s - L / 2) / (L / 2); pts.push(off(off(cm, ax, 0.42 * L - s), dd, -arch * (1 - k * k))); }
      fr = frames(pts, dd);
      xf.c = [pts[n >> 1][0], pts[n >> 1][1], 0];
      let cr = -1; for (let i = 0; i < n && cr < 0; i++) if (pts[i][2] > 0 !== pts[i + 1][2] > 0) cr = i;
      if (!out && pts[0][2] > 0) {                    // her nose breaks the water
        out = true; const p = pts[0]; ring(p[0], p[1], { r0: 6, v: 24, life: 2.2, a: 0.55 }); churn(p[0], p[1], 12, 40, 0.5, 1.6);
        for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; spout(p[0] + Math.cos(a) * 9, p[1] + Math.sin(a) * 9, rand(8, 19), rand(0.6, 1), 5, rand(0, 0.12)); }
        for (let k = 0; k < 26; k++) { const a = rand(0, TAU), sp = rand(12, 46); drop(p[0] + Math.cos(a) * 6, p[1] + Math.sin(a) * 6, 1, Math.cos(a) * sp, Math.sin(a) * sp, rand(60, 135)); }
        wet.say('splash', p[0], p[1], { vol: 0.5, rate: 0.8, range: 500, voices: 3 });
      }
      if (out && !landed) {
        if (cr >= 0) { const p = pts[cr]; if (Math.random() < dt * 70) churn(p[0], p[1], rad[cr] * 1.3, 3, 0.5, 1.4); if (Math.random() < dt * 2.2) ring(p[0], p[1], { r0: 9, v: 20, life: 2, a: 0.4 }); }
        const rate = 60 * (1 - smooth(0.3, 1.7, t));           // water pouring off her as she rises
        for (let k = 0; k < 4; k++) { const i = (Math.random() * n) | 0, p = pts[i]; if (p[2] > 4 && Math.random() < (dt * rate) / 4) drop(p[0] + rand(-1, 1) * rad[i], p[1], p[2] - rad[i] * rand(0, 1), rand(-12, 12), rand(-12, 12), vz * 0.3 + rand(-12, 16)); }
      }
      if (!landed && vz < 0 && z < 7) {               // she lands along her whole length
        landed = t; jet = 0.22;
        for (let i = 0; i <= n; i += 3) {
          const p = pts[i], mid = 1 - 0.55 * Math.abs((2 * i) / n - 1);
          spout(p[0] + rand(-3, 3), p[1] + rand(-4, 4), rand(18, 42) * mid, rand(0.9, 1.5), rand(6, 10), rand(0, 0.14));
          for (let k = 0; k < 4; k++) { const s = pick([1, -1]), sp = rand(30, 125), al = rand(-25, 25); drop(p[0] + rand(-4, 4), p[1] + rand(-4, 4), rand(0, 4), -sh * s * sp + ch * al, ch * s * sp + sh * al, rand(50, 165), true); }
          churn(p[0], p[1], 20, 24, 0.8, 4.6);
        }
        ring(cm[0], cm[1], { r0: 26, v: 36, life: 3.2, a: 0.62 }); ring(cm[0], cm[1], { r0: 18, v: 28, life: 3.4, a: 0.5, delay: 0.3 }); ring(cm[0], cm[1], { r0: 10, v: 22, life: 3.8, a: 0.42, delay: 0.85 });
        for (let k = 0; k < 40; k++) mist(cm[0] + rand(-40, 40), cm[1] + rand(-22, 22), rand(2, 12), rand(-30, 30), rand(-30, 30), rand(20, 70), rand(0.8, 2));
        wet.say('splash', cm[0], cm[1], { vol: 1, rate: 0.55, range: 900, voices: 3 });
        wet.say('splash', cm[0], cm[1], { vol: 0.8, rate: 0.75, range: 900, delay: 0.18, voices: 3 });
      }
      if (jet > 0 && (jet -= dt) <= 0) {      // the column that jumps up after
        for (let k = 0; k < 7; k++) spout(cm[0] + rand(-16, 16), cm[1] + rand(-9, 9), rand(30, 58), rand(1.1, 1.5), rand(5, 8), rand(0, 0.1));
        for (let k = 0; k < 30; k++) drop(cm[0] + rand(-14, 14), cm[1] + rand(-9, 9), 1, rand(-20, 20), rand(-20, 20), rand(100, 215), Math.random() < 0.5);
      }
      return !landed || t < landed + 3.2;
    },
    draw(G) {
      if (!pts) return;
      G.ua = 0.62 * (landed ? 1 - smooth(landed + 0.9, landed + 2.8, t) : 1);
      let top = -1e9; for (let i = 0; i <= n; i += 4) top = Math.max(top, pts[i][2] + rad[i]);
      G.xf = xf;
      if (top < -4) G.sunk(); else G.open(pts, 28);
      whaleParts(G, pts, rad, fr, n, 0.5 * smooth(0.3, 1.2, t) * (1 - 0.6 * smooth(2.2, 3.4, t)));
    },
    flee() { return !out; },
  };
}

// ---- flying fish: a school bursts out together, each one a long flat glide on stiff wings ----
const FISH = mkPal([52, 86, 140], [178, 200, 222], [242, 246, 250], { t1: 0.3, t2: -0.2 }), FWING = pk(168, 208, 238), FWING2 = pk(208, 230, 246), FRIB = flat([150, 192, 228]);
const FISH_R = [0.8, 1.2, 1.45, 1.45, 1.35, 1.2, 1.0, 0.9, 0.75, 0.65];
function FlyingFish(tr, wet0w) {
  const xf = { c: [tr.x, tr.y, 0], k: SIZE.fish }, { ring, churn, drop, fleck } = scaledWet(wet0w, xf);
  const n = 5 + ((Math.random() * 4) | 0);
  const fish = Array.from({ length: n }, () => ({ x: tr.x + rand(-24, 24), y: tr.y + rand(-24, 24), h: tr.h + rand(-0.2, 0.2), d: rand(0, 0.7), v0: rand(118, 150), T: rand(1.3, 2.3), zm: rand(4, 8), turn: rand(-0.22, 0.22), st: 0, z: 0, dz: 0 }));
  let t = 0;
  const zf = (f, p) => f.zm * Math.sin(Math.PI * Math.pow(clamp(p, 0, 1), 0.6));
  return {
    pos: () => [fish[0].x, fish[0].y, 0],
    update(dt) {
      t += dt; let alive = false;
      for (const f of fish) {
        const p = (t - f.d) / f.T; if (p < 0) { alive = true; continue; } if (f.st === 2) continue;
        xf.c = [f.x, f.y, f.z];
        const ch = Math.cos(f.h), sh = Math.sin(f.h), v = f.v0 * (1 - 0.5 * p);
        const burst = (k) => { ring(f.x, f.y, { r0: 1.5, v: 9, life: 0.8, a: 0.42 }); churn(f.x, f.y, 2.5, 3, 0.3, 0.7); for (let i = 0; i < k; i++) drop(f.x, f.y, 1, ch * rand(10, 40) + rand(-10, 10), sh * rand(10, 40) + rand(-10, 10), rand(18, 42)); };
        if (f.st === 0) { f.st = 1; burst(4); }
        if (p >= 1) { f.st = 2; burst(5); continue; }
        alive = true; f.h += f.turn * dt; f.x += ch * v * dt; f.y += sh * v * dt; f.z = zf(f, p); f.dz = (zf(f, p + 0.01) - f.z) / (0.01 * f.T) / v;
        if (f.z < 2.2 && Math.random() < dt * 70) fleck(f.x - ch * 4 + rand(-1, 1), f.y - sh * 4 + rand(-1, 1), rand(0.3, 0.7));        // her tail still sculling in the water
      }
      return alive;
    },
    draw(G) {
      G.ua = 0.5;
      for (const f of fish) {
        if (f.st !== 1) continue;
        const t3 = nrm([Math.cos(f.h), Math.sin(f.h), clamp(f.dz, -0.4, 0.5) + 0.1]), l = [-Math.sin(f.h), Math.cos(f.h), 0], d = nrm(cross(t3, l)), c = [f.x, f.y, f.z + 1.2];
        xf.c = c; G.xf = xf;
        G.open([c], 13);
        for (let i = 0; i < 10; i++) { const p = off(c, t3, 4.5 - i); G.ball(p[0], p[1], p[2], FISH_R[i], d, FISH); }
        const sh0 = off(c, t3, 1.6), hp = off(c, t3, -1.6), tl = off(c, t3, -4.6);
        for (const s of [1, -1]) {
          const tip = off(off(off(sh0, l, s * 8), t3, -2.2), d, 1.3), back = off(off(sh0, t3, -3.6), l, s * 1.4);
          G.tri(off(sh0, t3, 1.2), tip, back, FWING, FWING2, d); G.cone(off(sh0, t3, 1.2), tip, 0.6, 0.5, d, FRIB);
          G.tri(hp, off(off(hp, l, s * 3.4), t3, -2.4), off(hp, t3, -1.8), FWING, FWING2, d);
        }
        G.tri(tl, off(off(tl, t3, -2.8), d, 1.6), off(off(tl, t3, -3.6), d, -2.6), FISH.b, FISH.b);
      }
    },
  };
}

// ---- a sea turtle: up for a few breaths, then down again ----
const SKIN = mkPal([98, 106, 68], [142, 148, 98], [208, 202, 152]), SK = pk(112, 120, 78);
const SHELL_RIM = pk(58, 48, 30), SHELL_SEAM = pk(74, 60, 36), SHELL_LIT = pk(162, 138, 78), SHELL_C = pk(128, 106, 58);
const SHELL = { fn(a, ny, nz, sh, c, fr) {
  if (nz < 0.775) return SHELL_RIM;
  const u = (a * fr.t[0] + ny * fr.t[1] + nz * fr.t[2]) * 3.4 + 0.5, row = Math.floor(u), v = (a * fr.l[0] + ny * fr.l[1] + nz * fr.l[2]) * 2.7 + (row & 1) * 0.5;
  if (u - row < 0.16 || v - Math.floor(v) < 0.18) return SHELL_SEAM;
  return nz > 0.93 && a * LX + ny * LY < 0.05 ? SHELL_LIT : SHELL_C;
} };
function Turtle(tr, wet0w) {
  const xf = { c: [tr.x, tr.y, 0], k: SIZE.turtle }, { ring, fleck } = scaledWet(wet0w, xf);
  const ch = Math.cos(tr.h), sh = Math.sin(tr.h), l = [-sh, ch, 0];
  let t = 0, said = 0;
  const breath = (x) => Math.max(smooth(2.0, 2.4, x) * (1 - smooth(3.0, 3.4, x)), smooth(4.6, 5.0, x) * (1 - smooth(5.6, 6.0, x)));
  const state = () => {
    const u = 9 * t + 5 * smooth(7, 9, t), zc = -9 * (1 - smooth(0, 1.5, t)) - 15 * smooth(7.1, 9, t) + 0.45 * Math.sin(t * 1.7), pit = -0.5 * smooth(6.9, 7.8, t);
    return { c: [tr.x + ch * u, tr.y + sh * u, zc], pit };
  };
  return {
    pos: () => state().c,
    update(dt) {
      t += dt; const { c } = state();
      xf.c = [c[0], c[1], 0];
      const mark = (k, at, o) => { if (said < k && t > at) { said = k; ring(c[0] + ch * (o ? 12 : 0), c[1] + sh * (o ? 12 : 0), o ? { r0: 1.5, v: 6, life: 1.2, a: 0.36 } : { r0: 6, v: 8, life: 2.4, a: 0.42 }); } };
      mark(1, 1.2); mark(2, 2.1, true); mark(3, 4.7, true); mark(4, 7.3);
      if (t > 1.3 && t < 7.2 && Math.random() < dt * 5) fleck(c[0] + rand(-10, 10), c[1] + rand(-8, 8), rand(0.4, 0.9));
      return t < 9.2;
    },
    draw(G) {
      const { c, pit } = state(), fade = smooth(0, 1.2, t) * (1 - smooth(7.6, 9, t)); if (fade < 0.02) return;
      const t3 = [ch * Math.cos(pit), sh * Math.cos(pit), Math.sin(pit)], d = nrm(cross(t3, l));
      xf.c = [c[0], c[1], 0]; G.xf = xf;
      G.open([c], 26);
      G.ua = 0.58 * fade;
      for (const k of [-5, 0, 5]) { const p = off(c, t3, k); G.ball(p[0], p[1], p[2] - 8.2, 7, d, SKIN); }         // her body, under the water
      const lift = breath(t) * 3.6, nk = off(c, t3, 8), hd = off(c, t3, 13.5);
      G.cone([nk[0], nk[1], nk[2] - 2.6], [hd[0], hd[1], hd[2] - 2.9 + lift], 2.0, 2.4, d, SKIN);                    // head and neck
      const ph = t * 2.2;
      for (const s of [1, -1]) {       // flippers: the fore pair rowing, the hind pair trailing
        const root = off(off(c, t3, 5.5), l, s * 6.5), tip = off(off(root, l, s * 8), t3, 4.5 * Math.cos(ph) - 2);
        root[2] -= 2; tip[2] += -1.6 + 2.3 * Math.sin(ph);
        G.tri(off(root, t3, 1.8), tip, off(root, t3, -1.8), SK, SK, d);
        const r2 = off(off(c, t3, -7), l, s * 4), e2 = off(off(r2, t3, -4.5), l, s * 2.5); r2[2] -= 2.4; e2[2] -= 2.6;
        G.tri(off(r2, l, s * 1.5), e2, off(r2, l, -s * 1.5), SK, SK, d);
      }
      G.ua = 0;                        // the dome of her shell is all that rides above the water
      for (const k of [-3.4, 3.4]) { const p = off(c, t3, k); G.ball(p[0], p[1], p[2] + 3.3 - 12, 12, d, SHELL, { u: 0, t: t3, l }); }
    },
    flee() { if (t < 6.9) t = 6.9; return false; },       // down she goes
  };
}

// ---- a ray leaps clear, beats its wings in the air, and comes down flat ----
const RAY = mkPal([38, 42, 54], [38, 42, 54], [234, 236, 240], { t1: -0.2, t2: -0.2 }), RAY_T = pk(38, 42, 54), RAY_B = pk(234, 236, 240), RAY_TAIL = flat([38, 42, 54]);
function Manta(tr, wet) {
  const { ring, churn, spout, drop } = wet;
  const ch = Math.cos(tr.h), sh = Math.sin(tr.h), G0 = 92, VZ = 64, T = (2 * VZ) / G0;
  let t = -1.5, u = 0, z = -8, vz = 0, st = 0, wet0 = 0; const turn = pick([1, -1, 0]);
  return {
    pos: () => [tr.x + ch * u, tr.y + sh * u, z],
    update(dt) {
      t += dt;
      const p = [tr.x + ch * u, tr.y + sh * u];
      if (t < 0) { u += 62 * dt; const s = smooth(-0.4, 0, t); z = -8 * (1 - s); }
      else if (st < 2) {
        if (st === 0) {
          st = 1; vz = VZ; wet0 = 0.5; ring(p[0], p[1], { r0: 4, v: 17, life: 1.5 }); churn(p[0], p[1], 8, 18, 0.4, 1.2);
          for (let k = 0; k < 5; k++) spout(p[0] + rand(-7, 7), p[1] + rand(-5, 5), rand(4, 9), rand(0.4, 0.6), 4, rand(0, 0.08));
          for (let k = 0; k < 12; k++) drop(p[0] + rand(-5, 5), p[1] + rand(-4, 4), 1, ch * rand(0, 40) + rand(-16, 16), sh * rand(0, 40) + rand(-16, 16), rand(30, 80));
        }
        vz -= G0 * dt; z += vz * dt; u += 54 * dt;
        if ((wet0 -= dt) > 0 && Math.random() < dt * 40) drop(p[0] + rand(-10, 10), p[1] + rand(-6, 6), Math.max(1, z - 1), rand(-8, 8), rand(-8, 8), rand(-8, 10));
        if (z <= 0 && vz < 0) {      // flat on the water: a wide, low slap
          st = 2; z = 0; ring(p[0], p[1], { r0: 12, v: 24, life: 2.2, a: 0.58 }); ring(p[0], p[1], { r0: 7, v: 17, life: 2.5, a: 0.44, delay: 0.3 }); churn(p[0], p[1], 17, 70, 0.6, 2.6);
          for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU + rand(-0.2, 0.2), r = rand(7, 15); spout(p[0] + Math.cos(a) * r, p[1] + Math.sin(a) * r, rand(6, 15), rand(0.5, 0.85), 5, rand(0, 0.08)); }
          for (let k = 0; k < 40; k++) { const a = rand(0, TAU), sp = rand(25, 105); drop(p[0] + Math.cos(a) * rand(0, 12), p[1] + Math.sin(a) * rand(0, 10), 1, Math.cos(a) * sp, Math.sin(a) * sp, rand(22, 92), Math.random() < 0.3); }
          wet.say('splash', p[0], p[1], { vol: 0.55, rate: 1.1, range: 380, voices: 3 });
        }
      } else { u += 30 * Math.exp(-(t - T) * 2) * dt; z = -9 * smooth(T, T + 1.6, t); }
      return t < T + 2;
    },
    draw(G) {
      const air = st === 1, k = clamp(t / T, 0, 1);
      const pit = t < 0 ? 0.95 * smooth(-0.35, 0, t) : air ? 0.95 - 1.1 * Math.pow(k, 1.4) : -0.15 * (1 - smooth(T, T + 0.5, t));
      const flap = air ? 1.0 * Math.sin(k * Math.PI * 3 - 0.4) : 0.3 * Math.sin(t * 4.4), roll = air ? turn * TAU * smooth(0.12, 0.9, k) : 0;
      G.ua = 0.6 * smooth(-1.5, -0.9, t) * (1 - smooth(T + 0.6, T + 1.9, t));
      const t3 = [ch * Math.cos(pit), sh * Math.cos(pit), Math.sin(pit)], l0 = [-sh, ch, 0], d0 = nrm(cross(t3, l0));
      const d = add(mul(d0, Math.cos(roll)), mul(l0, Math.sin(roll))), l = sub(mul(l0, Math.cos(roll)), mul(d0, Math.sin(roll)));
      const c = [tr.x + ch * u, tr.y + sh * u, z + 1], nose = off(c, t3, 8), tail = off(c, t3, -9);
      if (z < -7) G.sunk(); else G.open([c], 34);
      for (const s of [1, -1]) {
        const a1 = flap * 0.5, a2 = flap * 1.5, inn = off(off(off(c, l, s * 8 * Math.cos(a1)), d, 8 * Math.sin(a1)), t3, -1);
        const tip = off(off(off(inn, l, s * 9.5 * Math.cos(a2)), d, 9.5 * Math.sin(a2)), t3, -3.5), fi = off(inn, t3, 4), bi = off(inn, t3, -5);
        G.tri(nose, fi, c, RAY_T, RAY_B, d); G.tri(c, fi, bi, RAY_T, RAY_B, d); G.tri(c, bi, tail, RAY_T, RAY_B, d); G.tri(fi, tip, bi, RAY_T, RAY_B, d);
        G.cone(nose, fi, 0.9, 0.8, d, RAY); G.cone(fi, tip, 0.8, 0.6, d, RAY);
        G.tri(off(nose, l, s * 1.2), off(off(nose, l, s * 2.6), t3, 3.6), off(off(nose, l, s * 3.4), t3, -0.5), RAY_T, RAY_T, d);       // the horns beside its mouth
      }
      G.cone(nose, tail, 2.6, 1.3, d, RAY); G.cone(tail, off(tail, t3, -12), 0.8, 0.5, d, RAY_TAIL);
    },
    flee() { return t < -0.4; },
  };
}

// ---- gulls: each one steers for itself around a point on the water, beating a while and then gliding ----
const GULL_HEAD = mkPal([246, 247, 245], [240, 242, 242], [214, 220, 226]), GULL_BODY = mkPal([170, 178, 190], [238, 240, 242], [216, 222, 228]);
const G_TOP = pk(166, 174, 186), G_UND = pk(226, 230, 234), G_TIP = pk(44, 46, 54), G_WHITE = pk(244, 246, 246);
const BEAK = flat([232, 178, 56]), SILVER = flat([190, 208, 224]), G_EDGE = flat([150, 158, 172]), G_TIPEDGE = flat([44, 46, 54]);
function drawGull(G, b) {
  const ch = Math.cos(b.h), sh = Math.sin(b.h), t = nrm([ch, sh, clamp(b.vz / b.v, -0.45, 0.45)]), s0 = [-sh, ch, 0], u0 = nrm(cross(t, s0));
  const bk = clamp(b.w * 0.55, -0.8, 0.8), s = sub(mul(s0, Math.cos(bk)), mul(u0, Math.sin(bk))), up = add(mul(u0, Math.cos(bk)), mul(s0, Math.sin(bk)));
  const c = [b.x, b.y, b.z], at = (k) => off(c, t, k);
  G.xf = { c, k: SIZE.gull };
  if (!G.open([c], 18, true)) { G.ball(c[0], c[1], c[2], 2, up, GULL_BODY); return; }       // out of sight: only her shadow may show
  G.cone(at(-4.2), at(-2), 1.2, 1.9, up, GULL_BODY); G.cone(at(-2), at(0.6), 1.9, 2.1, up, GULL_BODY); G.cone(at(0.6), at(2.8), 2.1, 1.7, up, GULL_BODY); G.cone(at(2.8), at(4.6), 1.7, 1.45, up, GULL_HEAD);
  G.cone(at(5.6), at(7.6), 0.8, 0.5, up, BEAK);
  G.tri(at(-3.8), off(at(-8.2), s, 2.5), off(at(-8.2), s, -2.5), G_WHITE, G_WHITE, up);
  const f = b.f, p1 = f * 0.72 * Math.sin(b.th) + (1 - f) * 0.14 + b.bias, p2 = f * 0.95 * Math.sin(b.th - 1.1) + (1 - f) * -0.08 + b.bias * 0.5;
  for (const sd of [1, -1]) {
    const S = off(off(c, s, sd * 1.3), up, 0.8), Wr = off(off(off(S, s, sd * 5.2 * Math.cos(p1)), up, 5.2 * Math.sin(p1)), t, -0.5), Tp = off(off(off(Wr, s, sd * 6.8 * Math.cos(p2)), up, 6.8 * Math.sin(p2)), t, -2.6);
    const Sf = off(S, t, 2.1), Sb = off(S, t, -2.7), Wf = off(Wr, t, 1.7), Wb = off(Wr, t, -2.3), Mf = mix(Wf, Tp, 0.58), Mb = mix(Wb, Tp, 0.58);
    G.tri(Sf, Wf, Wb, G_TOP, G_UND, up); G.tri(Sf, Wb, Sb, G_TOP, G_UND, up); G.tri(Wf, Mf, Mb, G_TOP, G_UND, up); G.tri(Wf, Mb, Wb, G_TOP, G_UND, up); G.tri(Mf, Tp, Mb, G_TIP, G_TIP, up);
    G.cone(Sf, Wf, 0.75, 0.7, up, G_EDGE); G.cone(Wf, Mf, 0.7, 0.6, up, G_EDGE); G.cone(Mf, Tp, 0.6, 0.5, up, G_TIPEDGE);
  }
  if (b.fish) { const p = off(at(7.4), up, -0.9); G.ball(p[0], p[1], p[2], 1.1, up, SILVER); }
}
/**
 * A flock of four to six round a point on the water (c: x, y in texels), flying in from just beyond the edge of
 * the view (env.seen). o.follow: a function giving a point to keep to instead (a ship's wake), in texels.
 */
function Gulls(c, wet, env, o = {}) {
  const { ring, churn, spout, drop } = wet;
  const n = 4 + ((Math.random() * 3) | 0), sgn = pick([1, -1]), ea = rand(0, TAU), xa = ea + Math.PI + rand(-1, 1), stay = o.follow ? rand(20, 30) : 17;
  let cx = c.x, cy = c.y, t = 0, leave = false, cry = rand(1, 4), hurry = 1;
  const birds = Array.from({ length: n }, (_, i) => {
    const a = ea + rand(-0.35, 0.35); let d = 60;
    while (d < 4000 && env.seen(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 60)) d += 20;
    d += 20 + i * rand(28, 46);
    return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, z: rand(46, 78) * SIZE.gullLift, z0: rand(46, 78) * SIZE.gullLift, h: a + Math.PI + rand(-0.3, 0.3), v: rand(58, 74), w: 0, vz: 0, R0: rand(50, 115), sgn: i === n - 1 && Math.random() < 0.3 ? -sgn : sgn,
      ph: rand(0, 6), th: rand(0, 6), f: 1, flap: true, ft: rand(0.6, 1.6), bias: 0, dip: null, fish: false };
  });
  return {
    air: true,
    pos: () => [cx, cy, 60],
    update(dt, env) {
      t += dt;
      if (!leave && o.follow) { const p = o.follow(); if (p) { const k = Math.min(1, dt * 1.2); cx += (p[0] - cx) * k; cy += (p[1] - cy) * k; } else leave = true; }
      if (!leave && t > stay) leave = true;
      if (leave) { cx += Math.cos(xa) * 110 * hurry * dt; cy += Math.sin(xa) * 110 * hurry * dt; }       // the point they keep to makes off, and they after it
      if (!leave && (cry -= dt) <= 0) { cry = rand(2.5, 7); const b = pick(birds); if (env.seen(b.x, b.y, b.z)) wet.say('gull', b.x, b.y, { vol: 0.4, range: 300, spread: 0.1, voices: 2 }); }
      let seen = false;
      for (const b of birds) {
        const dx = cx - b.x, dy = cy - b.y, r = Math.hypot(dx, dy), R = b.R0 + 24 * Math.sin(t * 0.33 + b.ph);
        const want = Math.atan2(dy, dx) + b.sgn * (Math.PI / 2) * Math.min(1.35, R / r);
        let e = want - b.h; e = Math.atan2(Math.sin(e), Math.cos(e));
        b.w += (clamp(e * 1.8, -1.5, 1.5) * (b.dip && b.dip.t < 1.6 ? 0.25 : 1) - b.w) * Math.min(1, dt * 3);
        const far2 = clamp((r - R * 1.4) / 160, 0, 1), v = b.v * (1 + 0.9 * far2) * (leave ? hurry : 1);      // left behind, she beats hard to catch up
        b.h += b.w * dt; b.x += Math.cos(b.h) * v * dt; b.y += Math.sin(b.h) * v * dt;
        let zt;
        if (b.dip) {               // down to the water for a fish, and up again beating hard
          const q = (b.dip.t += dt);
          zt = q < 1.3 ? lerp(b.dip.z, 2.6, smooth(0, 1.3, q)) : q < 1.5 ? 2.6 : lerp(2.6, b.z0, smooth(1.5, 4.2, q));
          if (q >= 1.3 && !b.dip.hit) {
            b.dip.hit = true; b.fish = Math.random() < 0.75; ring(b.x, b.y, { r0: 2, v: 12, life: 1.1 }); churn(b.x, b.y, 4, 7, 0.3, 0.9); spout(b.x, b.y, rand(3, 5), 0.35, 3);
            for (let k = 0; k < 8; k++) drop(b.x, b.y, 1, Math.cos(b.h) * rand(5, 40) + rand(-12, 12), Math.sin(b.h) * rand(5, 40) + rand(-12, 12), rand(22, 52));
          }
          b.flap = q > 1.35; b.bias += ((q < 1.3 ? 0.32 : 0) - b.bias) * Math.min(1, dt * 5);
          if (q > 3.3) b.fish = false; if (q > 4.2) { b.dip = null; b.ft = rand(0.4, 1); }
        } else {
          zt = b.z + (b.z0 + 7 * Math.sin(t * 0.5 + b.ph) - b.z) * Math.min(1, dt * 0.9); b.bias *= Math.exp(-4 * dt);
          if ((b.ft -= dt) <= 0) { b.flap = !b.flap; b.ft = b.flap ? rand(0.7, 1.7) : rand(1.2, 3.4); }
          if (far2 > 0.3 || hurry > 1) b.flap = true;
          const ax = b.x + Math.cos(b.h) * b.v * 1.3, ay = b.y + Math.sin(b.h) * b.v * 1.3;
          if (!leave && t > 3 && Math.random() < dt * 0.07 && env.open(ax, ay) && !birds.some((q) => q.dip)) b.dip = { t: 0, z: b.z };
        }
        b.vz = (zt - b.z) / dt; b.z = zt;
        b.f += ((b.flap ? 1 : 0) - b.f) * Math.min(1, dt * 4.5); b.th += dt * TAU * 3.1 * (0.3 + 0.7 * b.f);
        if (env.seen(b.x, b.y, b.z)) seen = true;
      }
      return t < stay + 22 && (!leave || seen);
    },
    draw(G) { for (const b of birds) drawGull(G, b); },
    flee() { leave = true; hurry = 1.7; for (const b of birds) if (b.dip && !b.dip.hit) b.dip = null; return false; },       // gunfire: they are off
  };
}

// ---------------------------------------------------------------------------
// When and where they turn up
// ---------------------------------------------------------------------------
const sideways = () => (Math.random() < 0.5 ? 0 : Math.PI) + rand(-0.3, 0.3);                                  // across the view
const awayish = () => { const tilt = rand(-0.2, 0.85); return Math.random() < 0.5 ? -tilt : Math.PI + tilt; };      // across it or away from the eye, never straight at it
const slanting = () => pick([-1, 1]) * (Math.PI / 2 + pick([-1, 1]) * rand(0.4, 1.05));
const anyway = () => rand(0, TAU);

/**
 * The kinds: how far from the shore each keeps (coast, art px), how wide a berth it gives ships (berth, art px), how
 * long its track is (len, texels) and how long it takes over it (T, s), how far ahead of a moving ship to look for
 * its place (lead, s), and how likely it is (wt) that far (d, art px) from the land.
 */
export const KINDS = [
  { id: 'gulls', coast: 25, berth: 0, len: 0, T: 0, lead: 3, one: true, wt: (d, haunt) => (haunt || d < 450 ? 5 : 1.2) },
  { id: 'dolphins', coast: 90, berth: 34, len: 640, T: 8, lead: 3.5, dir: sideways, wt: () => 4 },
  { id: 'fish', coast: 70, berth: 30, len: 190, T: 2.5, lead: 1.5, dir: sideways, wt: () => 3 },
  { id: 'turtle', coast: 50, berth: 34, len: 90, T: 9, lead: 4, dir: anyway, wt: (d) => (d < 700 ? 2 : 0.7) },
  { id: 'ray', coast: 180, berth: 40, len: 170, T: 4, lead: 2, dir: slanting, wt: () => 0.8 },
  { id: 'blow', coast: 300, berth: 80, len: 330, T: 10, lead: 5, dir: slanting, wt: () => 0.9 },
  { id: 'breach', coast: 300, berth: 90, len: 70, T: 5, lead: 2, dir: awayish, wt: () => 0.3 },
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k]));

/** Which kinds can live `d` art px from the land, and how likely each is there (haunt: a settlement or a wreck is near). */
export function habitat(d, haunt = false) {
  return KINDS.filter((k) => d >= k.coast).map((k) => ({ id: k.id, w: k.wt(d, haunt) }));
}

export class SeaLife {
  /** fx: src/client/fx.js; sound(name, x, y, options): plays a sound at a place in the world (art px). */
  constructor(fx, sound) {
    this.wet = new Wet(fx, sound);
    this.paint = new Painter();
    this.things = [];
    this.next = rand(6, 14);          // seconds to the next arrival
    this.calm = 0;                    // seconds since gunfire before anything new turns up
    this.env = null;
    this._e = { seen: () => false, open: () => false };      // what an animal may ask of the world (set in update)
    this.vel = { x: 0, y: 0 };        // how the camera is moving, art px/s
    this.last = null;
    this.sheet = { bytes: this.paint.bytes, w: SHEET_W, h: SHEET_H, rows: 0, sprites: [] };
  }

  clear() { this.things.length = 0; this.wet.clear(); this.last = null; }

  /** Gunfire at (x, y), art px: the birds make off, what is under the water stays there, and nothing new comes for a while. */
  scare(x, y) {
    const e = this.env; if (!e) return;
    if (Math.hypot(x - e.cam.x, y - e.cam.y) > Math.hypot(e.w, e.h / KY) / 2 + 250) return;
    this.calm = 9;
    this.things = this.things.filter((th) => !(th.flee && th.flee()));
  }

  /**
   * env: { cam: { x, y, angle }, w, h: the view in art px, chart, wind,
   *        ships: [{ x, y, vx, vy }], me: our ship { x, y, heading, speed } or null,
   *        haunts: () => [{ x, y }] places gulls gather (settlements, wrecks) }
   */
  update(dt, env) {
    this.env = env;
    if (!(dt > 0)) return;
    const cam = env.cam;
    if (this.last) {
      const k = 1 - Math.exp(-dt * 3), vx = (cam.x - this.last.x) / dt, vy = (cam.y - this.last.y) / dt;
      if (Math.hypot(vx, vy) < 120) { this.vel.x += (vx - this.vel.x) * k; this.vel.y += (vy - this.vel.y) * k; } else { this.vel.x = this.vel.y = 0; }
    }
    this.last = { x: cam.x, y: cam.y };
    if (env.wind) { this.wet.wind.x = env.wind.x; this.wet.wind.y = env.wind.y; }
    const cs = Math.cos(cam.angle), sn = Math.sin(cam.angle), hw = env.w / 2, hh = env.h / 2;
    const E = this._e;
    E.seen = (x, y, z) => { const dx = x * H - cam.x, dy = y * H - cam.y; return Math.abs(dx * cs + dy * sn) < hw + 30 && Math.abs((-dx * sn + dy * cs) * KY - z * H) < hh + 30; };
    E.open = (x, y) => this._open(x * H, y * H, 20, 36);

    this.calm -= dt;
    if ((this.next -= dt) <= 0) {
      this.next = rand(14, 30);
      if (this.calm <= 0 && this.things.length < 4) this.spawn();
    }
    const far = Math.hypot(hw, hh / KY) + 500;
    for (let i = this.things.length - 1; i >= 0; i--) {
      const th = this.things[i], p = th.pos();
      if (!th.update(dt, E) || Math.hypot(p[0] * H - cam.x, p[1] * H - cam.y) > far) this.things.splice(i, 1);
    }
    this.wet.update(dt);
  }

  /** Is this point (art px) open water, `coast` clear of the land and `berth` of every ship? */
  _open(x, y, coast, berth, t = 0) {
    const e = this.env, f = e.chart.frame;
    if (f && (x < 0 || y < 0 || x > f.w || y > f.h)) return false;
    if (e.chart.dist(x, y) < coast) return false;
    for (const s of e.ships || []) if (Math.hypot(s.x + (s.vx || 0) * t - x, s.y + (s.vy || 0) * t - y) < berth) return false;
    return true;
  }
  /** A whole track, from (x, y) art px along h for len art px, taking T seconds over it. */
  _track(x, y, h, len, T, coast, berth) {
    const c = Math.cos(h), s = Math.sin(h);
    for (let q = 0; q <= 1.001; q += 0.125) if (!this._open(x + c * len * q, y + s * len * q, coast, berth, q * T)) return false;
    return true;
  }

  /**
   * Bring one on: of the given kind, or one that suits the water in view. at: { x, y } art px and h, to put it just
   * there (for the console and the tests). Returns it, or null if there was no room for one.
   */
  spawn(kind, at) {
    const e = this.env; if (!e || !e.chart) return null;
    const cam = e.cam, cs = Math.cos(cam.angle), sn = Math.sin(cam.angle), hw = e.w / 2, hh = e.h / 2 / KY;
    const make = (K, x, y, h, o) => {
      const tr = { x: x / H, y: y / H, h }, wet = this.wet;
      const th = K.id === 'gulls' ? Gulls(tr, wet, this._e, o) : K.id === 'dolphins' ? Dolphins(tr, wet, o) : K.id === 'fish' ? FlyingFish(tr, wet) : K.id === 'turtle' ? Turtle(tr, wet)
        : K.id === 'ray' ? Manta(tr, wet) : K.id === 'blow' ? WhaleBlow(tr, wet) : WhaleBreach(tr, wet, cam.angle);
      th.kind = K.id; this.things.push(th); return th;
    };
    if (at) { const K = KIND[kind] || KIND.dolphins; return make(K, at.x, at.y, at.h ?? (K.dir ? K.dir() + cam.angle : 0)); }

    const haunts = e.haunts ? e.haunts() : [];
    const have = new Set(this.things.map((th) => th.kind));
    for (let tries = 0; tries < 24; tries++) {
      // somewhere in the view as it will be a few seconds on
      const u = rand(-0.75, 0.75) * hw, v = rand(-0.7, 0.7) * hh, ox = u * cs - v * sn, oy = u * sn + v * cs;
      let px = cam.x + this.vel.x * 3 + ox, py = cam.y + this.vel.y * 3 + oy;
      const d = e.chart.dist(px, py), haunt = haunts.some((p) => Math.hypot(p.x - px, p.y - py) < 500);
      let K = KIND[kind];
      if (!K) {
        const open = habitat(d, haunt).filter((k) => !(KIND[k.id].one && have.has(k.id)));
        if (!open.length) continue;
        let r = Math.random() * open.reduce((a, k) => a + k.w, 0);
        K = KIND[(open.find((k) => (r -= k.w) < 0) || open[0]).id];
      }
      px = cam.x + this.vel.x * K.lead + ox; py = cam.y + this.vel.y * K.lead + oy;
      if (K.id === 'gulls') {
        if (!this._open(px, py, K.coast, 0)) continue;
        // with a ship under way in sight, as often as not they take up with her and follow her wake
        const me = e.me, follow = me && me.speed > 12 && Math.random() < 0.5
          ? () => { const m = this.env && this.env.me; return m ? [(m.x - Math.cos(m.heading) * 34) / H, (m.y - Math.sin(m.heading) * 34) / H] : null; } : null;
        return follow ? make(K, me.x, me.y, 0, { follow }) : make(K, px, py, 0);
      }
      if (K.id === 'dolphins' && e.me && e.me.speed > 18 && Math.random() < 0.45) {
        // a pod comes up alongside and keeps pace with her for a run of leaps
        const m = e.me, c = Math.cos(m.heading), s = Math.sin(m.heading), side = pick([1, -1]) * rand(30, 52), ahead = rand(-8, 26) + m.speed * 1.1;
        const x = m.x + c * ahead - s * side, y = m.y + s * ahead + c * side, v = clamp(m.speed * 1.04, 30, 54);
        if (!this._track(x - c * v * 1.2, y - s * v * 1.2, m.heading, v * 8.5, 0, K.coast, 0)) continue;
        return make(K, x, y, m.heading, { v: v / H });
      }
      // its track, with (px, py) in the middle of it
      const h = K.dir() + cam.angle, len = K.len * H, x = px - Math.cos(h) * len * 0.5, y = py - Math.sin(h) * len * 0.5;
      if (!this._track(x, y, h, len, K.T, K.coast, K.berth)) continue;
      // dolphins are placed by where the first of them leaps, a little way along their track
      return K.id === 'dolphins' ? make(K, x + Math.cos(h) * len * 0.14, y + Math.sin(h) * len * 0.14, h) : make(K, x, y, h);
    }
    return null;
  }

  /** Paint them for this frame. Fills batches.under and batches.shadows, adds the rings to batches.foam; returns the sheet for the renderer. */
  draw(renderer, cam, sun, batches) {
    const G = this.paint, cs = Math.cos(cam.angle), sn = Math.sin(cam.angle);
    G.start({ cx: cam.x / H, cy: cam.y / H, cos: cs, sin: sn, m0: renderer.mid[0] / H, m1: renderer.mid[1] / H, sw: Math.ceil(renderer.mid[0] * 2 / H), sh: Math.ceil(renderer.mid[1] * 2 / H) }, sun, batches.under, batches.shadows);
    if (this.things.length > 1) {
      const depth = (th) => { const p = th.pos(); return -(p[0] * H - cam.x) * sn + (p[1] * H - cam.y) * cs; };
      this.things.sort((a, b) => depth(a) - depth(b));           // the farther ones first
    }
    for (const th of this.things) { G.xf = null; th.draw(G); }
    G.xf = null;
    this.wet.draw(renderer, cam, batches.foam);
    this.sheet.rows = G.rows; this.sheet.sprites = G.sprites;
    return this.sheet;
  }
}
