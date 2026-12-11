/**
 * Carves a ship's company as sprite stacks: the captain and her hands, far finer than
 * the few voxels the game gives a sailor at sea. Nothing in the game draws them yet
 * (the inventory's portrait is the game's own model), so the strips are not kept in the
 * repository: run this to make them.
 *
 * The figure is the "lifelike" captain of the character studies: cut from voxels half
 * the unit, built close to a real person's proportions, with a face, fingers, buttons
 * and a tricorne. A hand is the same body in a sailor's slops: shirt sleeves rolled,
 * canvas trousers to the calf, bare feet, a kerchief or a tarred hat.
 *
 * Which figures are wanted is read from the ships' fine models (assets/hd/<class>.js,
 * written by tools/build_assets.py): each lists her crew as [across, forward, up, facing,
 * figure]. A figure's name says who it is:
 *   captain_<coat>_<pose>        coat: red, blue or white     pose: wheel, stand
 *   hand_<shirt>_<hat>_<pose>    colours as the game's sailors pose: stand, akimbo, ease, look
 *
 * Output, in assets/hd: crew<n>.png and crew<n>_n.png for n = 0..3, the figures at full
 * grain and at a half, a quarter and an eighth of it (for a renderer to draw whichever
 * comes nearest a voxel to the pixel), and crew.js, which says where every slice is.
 *
 *   node tools/build_crew.mjs [--preview sheet.png]
 *
 * Run it after `python3 tools/build_assets.py --fine` has written the fine models.
 */
import { readdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HD = path.join(ROOT, 'assets', 'hd');

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const frac = (v) => v - Math.floor(v);
const hashOf = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// ---------------------------------------------------------------------------
// The build: voxels to the unit, and each part's own stretch (across, front to back, along its length)
// ---------------------------------------------------------------------------
const Q = 2;
const BD = { leg: [0.86, 0.86, 1.54], foot: [0.86, 0.9, 0.95], body: [0.92, 0.86, 1.3], arm: [0.8, 0.8, 1.46], hand: 0.8, head: 0.8, gear: 1.25 };
// The block the figure is carved in, in units (the front is +y)
const UW = 104, UD = 112, UH = 96, CX = 52, CY = 48;
const GW = UW * Q, GD = UD * Q, GH = UH * Q;
const THIGH = 8.5, SHIN = 9.5, ARM = 5.6;

const C = { SKIN: 1, LID: 2, HAIR: 3, HAT: 4, TRIM: 5, COAT: 6, FACING: 7, VEST: 8, SHIRT: 9, BREECHES: 10, BOOT: 11, CUFF: 12,
  STRAP: 13, SASH: 14, EYE: 15, FEATHER: 16, RIBBON: 17, SCAB: 18, STEEL: 19, GUNWOOD: 20, IRON: 21, WHITE: 22 };
const DARK = 28, DK = (c) => c + DARK;        // every colour has a darker twin, for seams, folds and strands
const GEAR = { STEEL: '#cfd8df', GUNWOOD: '#74482a', IRON: '#50545e', WHITE: '#f6f0e2' };

const CAPTAINS = {
  blue: {        // the Royal Navy's
    beard: 0, long: 0, epaulettes: 1, baldric: 1, sashTail: 0, cuffTrim: 1, hatTrim: 1,
    pal: { SKIN: '#e2a981', LID: '#b97c5c', HAIR: '#6d4529', HAT: '#252839', TRIM: '#e6b83e', COAT: '#28497f', FACING: '#ece4cf', VEST: '#ece4cf',
      SHIRT: '#fcf7ea', BREECHES: '#e4d9bd', BOOT: '#2d2828', CUFF: '#433b38', STRAP: '#f1e9d6', SASH: '#2d2828', EYE: '#4a2f24', FEATHER: '#f4eede', RIBBON: '#1d1c24', SCAB: '#3a2a22' },
  },
  red: {         // Spain's
    beard: 2, long: 0, epaulettes: 0, baldric: 1, sashTail: 1, cuffTrim: 1, hatTrim: 1,
    pal: { SKIN: '#cf9468', LID: '#a36a48', HAIR: '#241c1c', HAT: '#201c20', TRIM: '#e0ac36', COAT: '#93281f', FACING: '#d9a431', VEST: '#34282a',
      SHIRT: '#f6eedc', BREECHES: '#2e262c', BOOT: '#633f24', CUFF: '#80562f', STRAP: '#5a3820', SASH: '#d9a431', EYE: '#3a2620', FEATHER: '#cf3a2c', RIBBON: '#93281f', SCAB: '#2c2020' },
  },
  white: {       // France's
    beard: 0, long: 1, epaulettes: 0, baldric: 0, sashTail: 1, cuffTrim: 0, hatTrim: 1,
    pal: { SKIN: '#eab890', LID: '#c28a68', HAIR: '#8c4420', HAT: '#262430', TRIM: '#e6b83e', COAT: '#e6dcc0', FACING: '#3465b2', VEST: '#3465b2',
      SHIRT: '#fffaf0', BREECHES: '#3465b2', BOOT: '#2d2828', CUFF: '#433b38', STRAP: '#5a3820', SASH: '#b3322a', EYE: '#4a2f24', FEATHER: '#fbf6ea', RIBBON: '#b3322a', SCAB: '#3a2a22' },
  },
};
// a hand's shirt and what is on the head, as the game colours its sailors (SHIRT in tools/build_assets.py)
const CLOTH = { white: '#ece8de', red: '#be342e', blue: '#405c96', dark: '#28242c' };
const SKINS = [['#e2a981', '#b97c5c'], ['#cf9468', '#a36a48'], ['#eab890', '#c28a68'], ['#b47a52', '#8c5a3a'], ['#8c5c3e', '#6a4028']];
const HAIRS = ['#6d4529', '#241c1c', '#8c4420', '#b98a4a', '#5a544e'];
const SLOPS = ['#343242', '#cdbb93', '#6a5642', '#343242'];

/** Who a figure is, from its name. */
function cast(name) {
  const p = name.split('_');
  if (p[0] === 'captain') return { ...CAPTAINS[p[1]], kind: 'captain', pose: p[2] };
  const h = hashOf(name), [skin, lid] = SKINS[h % SKINS.length];
  return {
    kind: 'hand', pose: p[3], beard: [0, 0, 1, 0, 2][(h >>> 4) % 5], long: 0, hat: p[2] === 'dark' ? 'round' : 'kerchief', striped: p[1] === 'white' && (h >>> 9) % 3 === 0,
    pal: { SKIN: skin, LID: lid, HAIR: HAIRS[(h >>> 12) % HAIRS.length], HAT: CLOTH[p[2]], TRIM: '#d2a848', COAT: CLOTH[p[1]], BREECHES: SLOPS[(h >>> 16) % SLOPS.length],
      SASH: p[1] === 'red' ? '#3a2a22' : ['#b3322a', '#3a2a22', '#3465b2'][(h >>> 20) % 3], EYE: '#3a2620', RIBBON: '#1d1c24', SHIRT: CLOTH[p[1]], FACING: '#3d5a94' },
  };
}

// frames: a rotation (row-major 3x3) and a translation, and for painting a stretch along the frame's own axes
const mm = (a, b) => {
  const r = new Array(9), A = a.r, B = b.r;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
  const t = b.t;
  return { r, t: [A[0] * t[0] + A[1] * t[1] + A[2] * t[2] + a.t[0], A[3] * t[0] + A[4] * t[1] + A[5] * t[2] + a.t[1], A[6] * t[0] + A[7] * t[1] + A[8] * t[2] + a.t[2]] };
};
const TR = (x, y, z) => ({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [x, y, z] });
const RX = (a) => { const c = Math.cos(a), s = Math.sin(a); return { r: [1, 0, 0, 0, c, -s, 0, s, c], t: [0, 0, 0] }; };
const RY = (a) => { const c = Math.cos(a), s = Math.sin(a); return { r: [c, 0, s, 0, 1, 0, -s, 0, c], t: [0, 0, 0] }; };
const RZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return { r: [c, -s, 0, s, c, 0, 0, 0, 1], t: [0, 0, 0] }; };
const chain = (...m) => m.reduce(mm);
const xf = (M, x, y, z) => { const r = M.r, t = M.t; return [r[0] * x + r[1] * y + r[2] * z + t[0], r[3] * x + r[4] * y + r[5] * z + t[1], r[6] * x + r[7] * y + r[8] * z + t[2]]; };
const sc = (M, s) => ({ r: M.r, t: M.t, s });
const uni = (k) => [k, k, k];
const ONE = [1, 1, 1];

const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vmul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vunit = (a, or) => { const l = Math.hypot(a[0], a[1], a[2]); return l < 1e-5 ? or : vmul(a, 1 / l); };
const square = (v, to) => vunit(vsub(v, vmul(to, vdot(v, to))), null);
const axes = (x, y, z, t) => ({ r: [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]], t: t.slice() });
function hang(from, to, hint) {
  const z = vunit(vsub(from, to), [0, 0, 1]), y = square(hint, z) || square([0, 1, 0], z) || square([1, 0, 0], z);
  return axes(vcross(y, z), y, z, from);
}
function reach(Sh, T, pole, len) {
  const v = vsub(T, Sh), far = Math.hypot(v[0], v[1], v[2]), dir = vunit(v, [0, 0, -1]);
  const d = clamp(far, 0.4, len * 2 - 0.03), h = Math.sqrt(Math.max(0, len * len - d * d / 4));
  const side = square(pole, dir) || square([0, 0, -1], dir) || [1, 0, 0];
  return [vadd(vadd(Sh, vmul(dir, d / 2)), vmul(side, h)), vadd(Sh, vmul(dir, d))];
}

/** Paint the voxels whose centres fall in a shape given in a frame's own coordinates. fn returns a colour, or 0. */
function put(g, M, [lo, hi, fn]) {
  const s = M.s || ONE, r = M.r, t = M.t;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let k = 0; k < 8; k++) {
    const p = xf(M, (k & 1 ? hi[0] : lo[0]) * s[0], (k & 2 ? hi[1] : lo[1]) * s[1], (k & 4 ? hi[2] : lo[2]) * s[2]);
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
  }
  x0 = Math.max(0, Math.floor(x0 * Q)); y0 = Math.max(0, Math.floor(y0 * Q)); z0 = Math.max(0, Math.floor(z0 * Q));
  x1 = Math.min(GW - 1, Math.ceil(x1 * Q)); y1 = Math.min(GD - 1, Math.ceil(y1 * Q)); z1 = Math.min(GH - 1, Math.ceil(z1 * Q));
  const iq = 1 / Q, i0 = 1 / s[0], i1 = 1 / s[1], i2 = 1 / s[2];
  for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = (x + 0.5) * iq - t[0], py = (y + 0.5) * iq - t[1], pz = (z + 0.5) * iq - t[2];
    const lx = (r[0] * px + r[3] * py + r[6] * pz) * i0, ly = (r[1] * px + r[4] * py + r[7] * pz) * i1, lz = (r[2] * px + r[5] * py + r[8] * pz) * i2;
    if (lx < lo[0] || lx > hi[0] || ly < lo[1] || ly > hi[1] || lz < lo[2] || lz > hi[2]) continue;
    const c = fn(lx, ly, lz);
    if (c) g[x + GW * (y + GD * z)] = c;
  }
}
const capsule = (a, b, ra, rb, col) => {
  const d0 = b[0] - a[0], d1 = b[1] - a[1], d2 = b[2] - a[2], L2 = d0 * d0 + d1 * d1 + d2 * d2 || 1e-6, R = Math.max(ra, rb);
  return [[Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.min(a[2], b[2]) - R], [Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, Math.max(a[2], b[2]) + R],
    (x, y, z) => {
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const t = clamp((px * d0 + py * d1 + pz * d2) / L2, 0, 1);
      const qx = px - d0 * t, qy = py - d1 * t, qz = pz - d2 * t, rr = ra + (rb - ra) * t;
      if (qx * qx + qy * qy + qz * qz > rr * rr) return 0;
      return typeof col === 'function' ? col(t, x, y, z) : col;
    }];
};
const ellipsoid = (c, r, col) => [[c[0] - r[0], c[1] - r[1], c[2] - r[2]], [c[0] + r[0], c[1] + r[1], c[2] + r[2]],
  (x, y, z) => {
    const u = (x - c[0]) / r[0], v = (y - c[1]) / r[1], w = (z - c[2]) / r[2];
    if (u * u + v * v + w * w > 1) return 0;
    return typeof col === 'function' ? col(x - c[0], y - c[1], z - c[2]) : col;
  }];
const pw = (v, p) => Math.pow(Math.abs(v), p);

const onSkull = (x, y, z) => (x / 4.6) ** 2 + (y / 4.5) ** 2 + (z / 4.9) ** 2 <= 1;
const BR = 3.7, S3 = TAU / 3;
const shoulder = (cap) => (cap.long ? 6.1 : cap.kind === 'hand' ? 6.2 : 6.5);
/** The lengths that follow from the build. */
const dims = (cap) => ({ hip: 18 * BD.leg[2], thigh: THIGH * BD.leg[2], shin: SHIN * BD.leg[2], legX: 2.9 * BD.body[0], shX: shoulder(cap) * BD.body[0],
  shZ: 10.4 * BD.body[2], arm: ARM * BD.arm[2], headZ: 14 * BD.body[2] + 4.3 * BD.head });
const strand = (x, y, z) => ((Math.floor(Math.atan2(x, -y) * 5 + z * 0.45) & 1) ? C.HAIR : DK(C.HAIR));

/** The captain's body: a coat over a waistcoat, a cravat at the throat, the belt, the sword's hilt. B is the frame of the hips. */
function paintTorso(g, cap, B0) {
  const B = sc(B0, BD.body);
  put(g, B, ellipsoid([0, 0, 0.3], [5.2, 3.5, 2.7], C.BREECHES));
  put(g, B, [[-7.5, -6, -0.5], [7.5, 6, 12.7], (x, y, z) => {
    const u = clamp(z / 12, 0, 1), ax = Math.abs(x);
    const a = 4.9 + Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5) - (u > 0.85 ? (u - 0.85) * 5 : 0) - (cap.long ? 0.35 : 0);
    const b = 3.3 + 0.6 * u, q = pw(x / a, 3) + pw(y / b, 3);
    if (q > 1) return 0;
    const front = y > 0.6;
    if (front && ax < 1.7 && z > 9.6) return (Math.floor(z * 1.4) & 1) ? DK(C.SHIRT) : C.SHIRT;      // the ruffles of the cravat
    if (cap.baldric && q > 0.4 && Math.abs(x - (z - 6.5)) < 1.25) {                         // from the right shoulder to the sword at the left hip
      if (front && Math.abs(z - 8.4) < 0.75) return Math.abs(z - 8.4) < 0.3 && Math.abs(x - (z - 6.5)) < 0.6 ? DK(C.STRAP) : C.TRIM;     // its buckle
      return Math.abs(x - (z - 6.5)) > 0.8 ? DK(C.STRAP) : C.STRAP;
    }
    if (front && ax < 2.3) {
      if (ax < 0.5 && frac(z / 1.5) < 0.36) return C.TRIM;                                  // a row of small buttons
      return ax > 1.85 ? DK(C.VEST) : C.VEST;
    }
    if (front && ax < 3.5) {
      if (q > 0.45 && Math.abs(ax - 2.9) < 0.32 && frac(z / 2 + 0.2) < 0.26 && z < 9.8) return C.TRIM;      // buttons down each lapel
      return ax > 3.2 ? DK(C.FACING) : C.FACING;
    }
    if (y < -0.6 && ax < 0.3 && z < 10) return DK(C.COAT);                               // the seam down the back
    if (y < -0.6 && Math.abs(ax - 1.7) < 0.42 && Math.abs(z - 3.1) < 0.42 && q > 0.4) return C.TRIM;      // two buttons at the back of the waist
    if (ax > 3.3 && Math.abs(z - 3.4 - 0.5 * (ax - 3.3)) < 0.28 && q > 0.5) return DK(C.COAT);            // the cloth drawn in at the waist
    if (ax > 3.3 && Math.abs(z - 5.6 - 0.3 * (ax - 3.3)) < 0.26 && y > -1 && q > 0.5) return DK(C.COAT);
    return C.COAT;
  }]);
  put(g, B, [[-7, -5.5, 0], [7, 5.5, 2.2], (x, y, z) => {
    if (pw(x / 5.6, 3) + pw(y / 4.1, 3) > 1) return 0;
    if (y > 2 && Math.abs(x) < 1.5 && z > 0.2 && z < 2.0) return Math.abs(x) < 0.85 && z > 0.75 && z < 1.45 ? C.SASH : C.TRIM;      // an open buckle
    return z < 0.45 || z > 1.8 ? DK(C.SASH) : C.SASH;
  }]);
  put(g, B, capsule([-6.0, 1.6, 1.2], [-5.7, 3.3, 2.7], 0.85, 0.85, (t) => (t > 0.72 ? C.TRIM : C.SCAB)));      // the hilt
  put(g, B, ellipsoid([-6.0, 1.3, 1.0], [1.4, 1.7, 1.3], C.TRIM));
  for (const s of [-1, 1]) put(g, B, ellipsoid([s * (shoulder(cap) - 0.4), 0, 11.2], [2.1, 2.3, 0.95], !cap.epaulettes ? C.COAT
    : (x, y, z) => (z < 0.25 && (x / 2.1) ** 2 + (y / 2.3) ** 2 > 0.5 && (Math.floor(Math.atan2(y, x) * 4.5) & 1) ? DK(C.TRIM) : C.TRIM)));      // the fringe of the epaulette
  put(g, B, capsule([0, 0, 11.4], [0, 0.2, 14], 2.0, 1.9, C.SKIN));
  put(g, B, [[-3.4, -3.4, 11.0], [3.4, 1.4, 13.0], (x, y, z) => {                // a standing collar, open at the throat
    const r = Math.hypot(x, y * 1.05);
    return r > 2.0 && r < 3.1 && y < 1.0 ? (z > 12.4 ? C.FACING : C.COAT) : 0;
  }]);
  put(g, B, ellipsoid([0, 1.7, 11.6], [2.0, 1.7, 1.7], (x, y, z) => ((Math.floor(z * 1.4 + 9) & 1) ? DK(C.SHIRT) : C.SHIRT)));
}

/** A hand's body: a loose shirt open at the neck, a sash or a belt round the waist. */
function paintShirt(g, cap, B0) {
  const B = sc(B0, BD.body);
  put(g, B, ellipsoid([0, 0, 0.3], [5.2, 3.5, 2.7], C.BREECHES));
  put(g, B, [[-7.5, -6, -0.5], [7.5, 6, 12.7], (x, y, z) => {
    const u = clamp(z / 12, 0, 1), ax = Math.abs(x);
    const a = 4.6 + Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5) - (u > 0.85 ? (u - 0.85) * 5 : 0);
    const b = 3.1 + 0.55 * u, q = pw(x / a, 3) + pw(y / b, 3);
    if (q > 1) return 0;
    const front = y > 0.6;
    if (front && z > 8.6 && ax < (z - 8.6) * 0.62) return z < 9.3 && ax > 0.3 ? C.LID : C.SKIN;      // open at the neck
    if (front && z > 8.2 && ax < (z - 8.2) * 0.62 + 0.55) return DK(C.COAT);                         // the edge of the opening
    if (front && ax < 0.3 && z > 3.4 && z <= 8.4) return DK(C.COAT);                                 // the placket below it
    if (cap.striped && (Math.floor(z * 0.95 + 0.3) & 1)) return C.FACING;                          // a striped shirt
    if (ax > 3.0 && Math.abs(z - 3.6 - 0.5 * (ax - 3.0)) < 0.28 && q > 0.5) return DK(C.COAT);       // the cloth bagging over the sash
    if (ax > 3.2 && Math.abs(z - 6.2 - 0.3 * (ax - 3.2)) < 0.26 && y > -1 && q > 0.5) return DK(C.COAT);
    if (y < -0.6 && Math.abs(ax - 1.4) < 0.26 && z > 6 && z < 10.4 && q > 0.45) return DK(C.COAT);   // gathers at the yoke
    return C.COAT;
  }]);
  put(g, B, [[-7, -5.5, 0], [7, 5.5, 2.4], (x, y, z) => {                                            // the sash
    if (pw(x / 5.5, 3) + pw(y / 4.0, 3) > 1) return 0;
    return z < 0.4 || z > 2.0 || Math.abs(z - 1.2) < 0.22 ? DK(C.SASH) : C.SASH;
  }]);
  put(g, B, ellipsoid([-4.6, 2.4, 1.0], [1.3, 1.3, 1.2], C.SASH));                                   // its knot at the hip, and the ends hanging
  put(g, B, capsule([-4.7, 2.7, 0.6], [-5.3, 3.3, -4.4], 1.0, 0.75, (t) => (t > 0.86 ? DK(C.SASH) : C.SASH)));
  for (const s of [-1, 1]) put(g, B, ellipsoid([s * (shoulder(cap) - 0.4), 0, 11.1], [2.0, 2.2, 0.95], C.COAT));
  put(g, B, capsule([0, 0, 11.2], [0, 0.2, 14], 2.0, 1.9, C.SKIN));
}

/** The head: the face, the beard, and what is worn on it. Hd0 is the head's frame. */
function paintHead(g, cap, Hd0, turned) {
  const Hd = sc(Hd0, uni(BD.head));
  const side = turned ? 2.5 : 3.3;                // turned, the hair at the temples is cut across the grain of the voxels: keep it thick enough not to show the skin through
  put(g, Hd, ellipsoid([0, 0, 0], [4.6, 4.5, 4.9], (x, y, z) => (z > 2.2 || y < -1.2 || (Math.abs(x) > side && y < 1.6 && z > -1.8) ? strand(x, y, z) : C.SKIN)));
  // The face is laid out in whole voxels, counted from the middle of the brow: an eye is three across (white, iris, white) and two tall.
  const vs = 1 / (Q * BD.head), eye = Math.floor(1.75 / vs), row = Math.floor(-0.45 / vs), lip = Math.floor(-3.3 / vs);
  for (const s of [-1, 1]) put(g, Hd, ellipsoid([s * 4.45, 0.3, -0.8], [0.8, 1.0, 1.45], C.SKIN));      // ears
  put(g, Hd, ellipsoid([0, 1.7, -2.7], [3.45, 3.0, 2.5], C.SKIN));                        // a jaw, so the cheeks stand upright and catch the light
  put(g, Hd, ellipsoid([0, 4.6, -0.7], [0.8, 1.05, 1.45], (x, y, z) => (z < -1.0 && y < 0.3 ? C.LID : C.SKIN)));      // the nose, shadowed beneath
  put(g, Hd, [[-3.6, 2.9, -3.6], [3.6, 5, 2.2], (x, y, z) => {
    if (!onSkull(x, y, z)) return 0;
    const i = Math.floor(Math.abs(x) / vs), k = Math.floor(z / vs);
    if (i >= eye - 1 && i <= eye + 2 && k === row + (i < eye ? 4 : 3)) return DK(C.HAIR);   // the brow, lifted at its inner end: seen from above, a level one scowls
    if (i >= eye - 1 && i <= eye + 1 && (k === row || k === row + 1)) return i === eye ? C.EYE : C.WHITE;
    if (!cap.beard && k === lip && i <= 1) return C.LID;                                  // the mouth
    return 0;
  }]);
  if (cap.beard) {
    put(g, Hd, [[-4.6, -0.3, -6.2], [4.6, 5.6, -0.6], (x, y, z) => {
      if ((x / 4.4) ** 2 + ((y - 1.2) / 4.0) ** 2 + ((z + 2.9) / 2.9) ** 2 > 1) return 0;
      return z > -1.7 && Math.abs(x) < 2.7 && y > 2 ? 0 : strand(x, -y, z);
    }]);
    put(g, Hd, [[-2.4, 3.4, -2.3], [2.4, 5.0, -1.4], () => C.HAIR]);                       // moustache
    if (cap.beard > 1) put(g, Hd, capsule([0, 3.3, -4.6], [0, 4.7, -7.4], 1.5, 0.6, C.HAIR));
  }
  if (cap.kind === 'captain') {
    // the tricorne: a round crown on a three-cornered brim, its point over the brow and its sides turned up
    put(g, Hd, [[-9, -9, BR - 0.5], [9, 9, BR + 5.2], (x, y, z) => {
      const r = Math.hypot(x, y), zc = z - BR;
      if (zc > 0.2 && zc < 4.7) { const rr = zc < 3 ? 4.0 : 4.0 * Math.sqrt(Math.max(0, 1 - ((zc - 3) / 1.7) ** 2)); if (r < rr) return C.HAT; }
      const th = Math.atan2(x, y), ph = (((th % S3) + S3) % S3) - Math.PI / 3;
      const edge = 5.1 - r * Math.cos(ph);                    // how far in from the nearest side of the brim
      if (edge < 0 || r > 7.9 - 1.5 * Math.max(0, Math.cos(th))) return 0;      // the point over the brow is the shortest, so the face shows
      const up = edge < 2.4 ? (2.4 - edge) * 1.25 : 0;
      if (zc < up - 0.3 || zc > up + 1.5) return 0;
      return cap.hatTrim && edge < 0.7 && zc > up + 0.4 ? C.TRIM : C.HAT;
    }]);
    put(g, Hd, ellipsoid([-4.5, 2.6, BR + 2.3], [1.0, 1.0, 1.35], (x, y, z) => (x * x + y * y + z * z < 0.36 ? C.TRIM : Math.hypot(x, y, z) > 0.85 ? C.WHITE : C.RIBBON)));      // a cockade on the turned-up brim
  } else if (cap.hat === 'round') {
    // a tarred round hat: a low flat crown, a narrow brim, a ribbon round it
    put(g, Hd, [[-7, -7, BR - 0.6], [7, 7, BR + 3.4], (x, y, z) => {
      const r = Math.hypot(x, y * 0.96), zc = z - BR;
      if (zc > 0 && zc < 3.2 && r < 4.1 - 0.12 * zc) return zc < 1.0 ? C.RIBBON : zc > 2.8 && r < 3.3 ? DK(C.HAT) : C.HAT;
      return zc > -0.5 && zc < 0.35 && r < 6.1 ? (r > 5.5 ? DK(C.HAT) : C.HAT) : 0;
    }]);
  } else {
    // a kerchief tied over the hair, knotted behind
    put(g, Hd, [[-5.2, -5.2, 0], [5.2, 5.2, 5.4], (x, y, z) => {
      if ((x / 5.0) ** 2 + (y / 4.9) ** 2 + (z / 5.3) ** 2 > 1) return 0;
      const hem = 2.5 - 0.42 * Math.max(0, -y) + 0.1 * Math.max(0, y);                    // across the brow, and lower behind
      if (z < hem) return 0;
      return z < hem + 0.55 || (Math.floor(Math.atan2(x, -y) * 2.2 + z * 0.9) & 3) === 0 ? DK(C.HAT) : C.HAT;
    }]);
    put(g, Hd, ellipsoid([1.6, -4.7, 0.9], [1.25, 1.1, 1.1], C.HAT));
    put(g, Hd, capsule([1.8, -4.9, 0.6], [3.3, -5.7, -3.4], 0.75, 0.5, (t) => (t > 0.8 ? DK(C.HAT) : C.HAT)));
    put(g, Hd, capsule([1.4, -5.1, 0.5], [0.9, -6.2, -2.8], 0.7, 0.45, (t) => (t > 0.8 ? DK(C.HAT) : C.HAT)));
  }
}

// ---------------------------------------------------------------------------
// Poses. An arm either hangs by its angles, or reaches for a place given from the hips (`hand`),
// its elbow kept towards `pole`.
// ---------------------------------------------------------------------------
const base = () => ({
  leg: [{ thigh: 0.02, knee: 0.03 }, { thigh: -0.02, knee: 0.03 }],
  arm: [{ yaw: 0, swing: 0.06, splay: 0.18, elbow: 0.28, sy: 0 }, { yaw: 0, swing: 0.02, splay: 0.18, elbow: 0.22, sy: 0 }],
  wrist: 0, skirt: 0, skirtX: 0, tail: -0.5, tailY: 0, feather: -0.5, featherZ: 0, sword: 0, look: 0,
});
const POSES = {
  stand: {},
  // at the wheel: a hand on a spoke to either side
  wheel: { leg: [{ thigh: 0.07, knee: 0.05 }, { thigh: -0.05, knee: 0.04 }], arm: [{ hand: [-4.6, 6.6, 8.2] }, { hand: [4.6, 6.6, 9.4] }], skirt: -0.3 },
  // hands on the hips, elbows out
  akimbo: { leg: [{ thigh: 0.05, knee: 0.03 }, { thigh: -0.05, knee: 0.03 }], arm: [{ hand: [-6.1, 1.0, 1.3], pole: [1, -0.45, 0.1] }, { hand: [6.1, 1.0, 1.3], pole: [1, -0.45, 0.1] }] },
  // at ease: the weight on one leg, a thumb in the sash, looking off to one side
  ease: { leg: [{ thigh: 0.16, knee: 0.2 }, { thigh: -0.05, knee: 0.02 }], arm: [{ swing: 0.2, splay: 0.2, elbow: 0.42 }, { hand: [4.4, 3.4, 1.5], pole: [1, -0.5, -0.2] }], look: 0.55 },
  // the lookout: a hand to the brow against the glare
  look: { leg: [{ thigh: 0.1, knee: 0.06 }, { thigh: -0.08, knee: 0.04 }], arm: [{ hand: [-6.2, 1.2, 1.4], pole: [1, -0.45, 0.1] }, { hand: [3.5, 3.6, 17.9], pole: [1, 0.1, 0.2] }], look: -0.25 },
};
const pose = (name) => {
  const b = base(), p = POSES[name];
  if (!p) throw new Error('No such pose: ' + name);
  return { ...b, ...p, leg: b.leg.map((l, i) => ({ ...l, ...(p.leg?.[i] || {}) })), arm: b.arm.map((a, i) => ({ ...a, ...(p.arm?.[i] || {}) })) };
};

/** Where the joints are for a pose. */
function rig(cap, P) {
  const D = dims(cap), [bx, , bz] = BD.body;
  const legM = (s, dz) => {
    const L = P.leg[s > 0 ? 1 : 0];
    const hip = chain(TR(CX + s * D.legX, CY, D.hip + dz), RX(L.thigh)), knee = chain(hip, TR(0, 0, -D.thigh), RX(-L.knee));
    return [hip, knee, chain(knee, TR(0, 0, -D.shin))];
  };
  // how far the hips must drop for the lower foot to stand on the deck, to the whole voxel
  let low = 1e9;
  for (const s of [-1, 1]) { const ankle = legM(s, 0)[2]; for (const [x, y] of [[-1.9, -2.2], [1.9, -2.2], [-1.9, 4], [1.9, 4]]) low = Math.min(low, xf(ankle, x * BD.foot[0], y * BD.foot[1], 0)[2]); }
  const dz = Math.round(-low * Q) / Q;
  const B = TR(CX, CY, D.hip + dz);
  const arms = [-1, 1].map((s) => {
    const A = P.arm[s > 0 ? 1 : 0];
    const at = [CX + s * D.shX, CY, D.hip + dz + D.shZ + A.sy];
    const T = A.hand ? xf(B, A.hand[0] * bx, A.hand[1] * BD.arm[2], A.hand[2] * bz) : null;
    let sh, el;
    if (!T) {
      sh = chain(TR(...at), RZ(s * A.yaw), RX(A.swing), RY(-s * A.splay));
      el = chain(sh, TR(0, 0, -D.arm), RX(A.elbow));
    } else {
      const pole = A.pole ? [s * A.pole[0], A.pole[1], A.pole[2]] : [s * 0.5, -0.25, -1];
      const [E, Hn] = reach(at, T, pole, D.arm);
      sh = hang(at, E, [0, 1, 0.35]); el = hang(E, Hn, [0, 1, 0.35]);
    }
    return { sh, el, hand: chain(el, TR(0, 0.2, -D.arm)) };
  });
  return { D, dz, B, legs: [legM(-1, dz), legM(1, dz)], arms };
}

/** One figure as voxels, in the big block: the limbs and what hangs first, then the body and the head over them. */
function carve(g, cap) {
  g.fill(0);
  const P = pose(cap.pose), rg = rig(cap, P), { dz, B, D } = rg, bodyF = sc(B, BD.body), hand = cap.kind === 'hand';
  for (const s of [-1, 1]) {
    const [hip, knee, ankle] = rg.legs[s > 0 ? 1 : 0];
    put(g, sc(hip, BD.leg), capsule([0, 0, 0.5], [0, 0, -THIGH], 2.5, hand ? 2.35 : 2.15, (t, x, y) => (Math.abs(y) < 0.3 && x * s > 1.3 ? DK(C.BREECHES) : C.BREECHES)));
    if (hand) {
      // slops: wide canvas trousers cut off at the calf, and bare feet
      put(g, sc(knee, BD.leg), capsule([0, 0, -SHIN * 0.4], [0, -0.2, -SHIN + 2.0], 1.75, 1.45, C.SKIN));
      put(g, sc(knee, BD.leg), capsule([0, 0, 0.5], [0, -0.1, -SHIN * 0.5], 2.4, 2.5, (t, x, y, z) => (z < -SHIN * 0.5 + 0.2 ? DK(C.BREECHES) : Math.abs(y) < 0.3 && x * s > 1.3 ? DK(C.BREECHES) : C.BREECHES)));
      put(g, sc(ankle, BD.foot), [[-1.9, -2.2, 0], [1.9, 4.0, 2.4], (x, y, z) => {
        if (y > 2.4 && (x / 1.9) ** 2 + ((y - 2.4) / 1.6) ** 2 > 1) return 0;
        if (z > 2.4 - 0.55 * Math.max(0, y - 0.4)) return 0;
        if (y < -1.4 && (x / 1.9) ** 2 + ((y + 1.4) / 0.8) ** 2 > 1) return 0;
        return y > 3.1 && (Math.floor((x + 1.9) / 0.76) & 1) ? C.LID : C.SKIN;            // toes
      }]);
    } else {
      put(g, sc(knee, BD.leg), capsule([0, 0, 0.4], [0, -0.2, -SHIN + 2.2], 2.25, 1.95, C.BOOT));
      put(g, sc(knee, BD.leg), capsule([0, 0, 0.7], [0, 0, -1.0], 2.8, 2.7, (t, x, y, z) => (z < -0.9 || z > 1.0 ? DK(C.CUFF) : C.CUFF)));      // the boot's top, turned down
      put(g, sc(ankle, BD.foot), [[-1.9, -2.2, 0], [1.9, 4.0, 2.6], (x, y, z) => {
        if (y > 2.4 && (x / 1.9) ** 2 + ((y - 2.4) / 1.6) ** 2 > 1) return 0;                 // a rounded toe
        if (z > 2.6 - 0.5 * Math.max(0, y - 0.6)) return 0;                                   // the instep falling to it
        if (y < -1.4 && (x / 1.9) ** 2 + ((y + 1.4) / 0.8) ** 2 > 1) return 0;
        return z < 0.5 || (y < -0.6 && z < 0.95) ? DK(C.BOOT) : C.BOOT;                       // sole and heel
      }]);
    }
  }
  if (!hand) {
    // the coat's skirts: flaring from the waist, open down the front
    put(g, bodyF, [[-10, -10, -10], [10, 10, 1.2], (x, y, z) => {
      const k = clamp(-z / 9.6, 0, 1), k2 = k * k;
      const yy = y - P.skirt * k2 + 0.7 * k, xx = x - P.skirtX * k2;
      const a = 5.6 + 2.0 * k, b = 3.8 + 1.9 * k;
      if (pw(xx / a, 2.6) + pw(yy / b, 2.6) > 1 || z < -9.6) return 0;
      const open = 1.9 + 1.7 * k, ax = Math.abs(xx);
      if (yy > 0.2 && ax < open) return 0;
      if (yy > 0.2 && ax < open + 1.2) return C.FACING;
      if (cap.cuffTrim && yy > 0.2 && ax < open + 1.75) return C.TRIM;                        // lace down the edge of the turnback
      if (ax > a * 0.7 && Math.abs(yy) < 2.0 && z < -2.0 && z > -3.7) {                       // a pocket flap on each hip, with its buttons
        if (z < -3.0 && z > -3.5 && frac(yy / 1.3 + 0.5) < 0.38) return C.TRIM;
        return Math.abs(yy) > 1.6 || z > -2.35 || z < -3.4 ? DK(C.COAT) : C.COAT;
      }
      if (yy < -b * 0.45 && k > 0.1 && (ax < 0.3 || Math.abs(ax - 1.9) < 0.3)) return DK(C.COAT);      // the vent and its pleats
      return k > 0.955 ? DK(C.COAT) : C.COAT;
    }]);
    if (cap.sashTail) put(g, bodyF, capsule([-4.0, 2.7, 0.8], [-4.8 + P.skirtX * 0.5, 3.4 + P.skirt * 0.4, -5.2], 1.1, 0.8, (t) => (t > 0.88 ? C.TRIM : t > 0.8 ? DK(C.SASH) : C.SASH)));
    put(g, bodyF, capsule([-5.9, 0.8, 0.4], [-7.3 - P.sword * 0.5, -7.0, -6.4 + P.sword * 0.4], 0.95, 0.75, (t) => (t > 0.86 || t < 0.12 ? C.TRIM : C.SCAB)));   // the cutlass's scabbard at the left hip
  }
  const hs = BD.hand, handS = [hs, hs, hs * Math.sqrt(BD.arm[2])], vs = 1 / (Q * hs);
  for (const { sh, el, hand: wrist } of rg.arms) {
    put(g, sc(sh, BD.arm), capsule([0, 0, 0.2], [0, 0, -ARM], 2.15, 1.9, C.COAT));
    if (hand) {
      put(g, sc(el, BD.arm), capsule([0, 0, -1.6], [0, 0, -4.6], 1.6, 1.4, C.SKIN));                                       // the forearm bare
      put(g, sc(el, BD.arm), capsule([0, 0, 0], [0, 0, -1.9], 1.95, 2.1, (t, x, y, z) => (z < -1.5 ? DK(C.COAT) : C.COAT)));   // the sleeve rolled above it
    } else {
      put(g, sc(el, BD.arm), capsule([0, 0, 0], [0, 0, -4.4], 1.9, 1.85, C.COAT));
      put(g, sc(el, BD.arm), [[-2.8, -2.8, -4.5], [2.8, 2.8, -1.7], (x, y, z) => {                // the big cuff, turned back and flaring to the elbow
        if (Math.hypot(x, y) > 2.25 + 0.14 * (z + 4.5)) return 0;
        if (z > -2.25) return cap.cuffTrim ? C.TRIM : DK(C.FACING);
        if (y < -0.9 && Math.abs(z + 3.3) < 0.3 && frac(x / 1.25 + 0.5) < 0.4) return C.TRIM;     // three buttons along its back
        return z < -4.2 ? DK(C.FACING) : C.FACING;
      }]);
      put(g, sc(el, BD.arm), [[-2.2, -2.2, -5.0], [2.2, 2.2, -4.4], (x, y) => (Math.hypot(x, y) > 2.05 ? 0 : (Math.floor(Math.atan2(y, x) * 3) & 1) ? DK(C.SHIRT) : C.SHIRT)]);      // the shirt's frill at the wrist
    }
    put(g, sc(wrist, handS), ellipsoid([0, 0, -0.1], [1.75, 1.5, 2.1], (x, y, z) => (z < -0.35 && (((Math.floor(x / vs) % 2) + 2) % 2) === 1 ? C.LID : C.SKIN)));      // fingers
    put(g, sc(wrist, handS), capsule([0, 1.1, 0.5], [0, 1.75, -1.1], 0.62, 0.55, C.SKIN));                                                                           // and a thumb
  }
  // what hangs from the head: the hair down the back, and the plume
  const Hd0 = chain(TR(CX, CY + 0.4, D.hip + D.headZ + dz), RZ(P.look)), Hd = sc(Hd0, uni(BD.head));
  if (cap.long) put(g, Hd, [[-7, -9, -10.5], [7, 2, 3], (x, y, z) => {
    const k = clamp((1 - z) / 10, 0, 1), k2 = k * k;
    const yy = y + 2.2 + k * 1.4 - P.tailY * k2, xx = x - P.tail * k2;
    const a = 5.1 - 1.3 * k2;
    return z < -9.8 || (xx / a) ** 2 + (yy / 2.7) ** 2 > 1 ? 0 : strand(xx, Math.min(yy, -0.5), 0);
  }]);
  else put(g, Hd, capsule([0, -4.0, -1.5], [P.tail, -5.4 + P.tailY * 0.6, -7.6], 1.4, 0.9, (t, x) => (t > 0.12 && t < 0.32 ? C.RIBBON : Math.abs(x - P.tail * t) < 0.3 ? DK(C.HAIR) : C.HAIR)));      // a queue, tied with a ribbon
  if (!hand) {
    const fx = 5.6 + P.feather * 0.4, plume = (t, x, y, z) => ((Math.floor((y + z) * 1.2) & 1) ? DK(C.FEATHER) : C.FEATHER);      // the barbs of the plume
    put(g, Hd, capsule([3.6, -1.5, BR + 2.2], [fx, -5.5, BR + 5.4], 1.25, 1.15, plume));
    put(g, Hd, capsule([fx, -5.5, BR + 5.4], [4.6 + P.feather, -8.6, BR + 4.2 + P.featherZ], 1.15, 0.6, plume));
  }
  (hand ? paintShirt : paintTorso)(g, cap, B);
  paintHead(g, cap, Hd0, P.look !== 0);
}

// ---------------------------------------------------------------------------
// From the block to slices: cut down to what is filled, lit, and made coarser for the far views
// ---------------------------------------------------------------------------
const hexRGB = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function palette(pal) {
  const out = new Array(64).fill(null);
  for (const [name, hex] of Object.entries({ ...GEAR, ...pal })) {
    const c = hexRGB(hex), i = C[name];
    out[i] = c; out[i + DARK] = mix(c.map((v) => v * 0.74), [40, 34, 70], 0.08);
  }
  return out;
}

const ALIGN = 8;      // the coarsest grain is an eighth: the box is cut on that grid, so that every grain's slices line up
/** The block cut down: { w, d, h, col (palette index per voxel, x + w * (y + d * z)), ox, oy (where the feet's middle is) }. */
function crop(g) {
  let x0 = GW, x1 = -1, y0 = GD, y1 = -1, z1 = -1;
  for (let z = 0; z < GH; z++) for (let y = 0; y < GD; y++) { const o = GW * (y + GD * z); for (let x = 0; x < GW; x++) if (g[o + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; z1 = z; } }
  x0 = Math.floor(x0 / ALIGN) * ALIGN; y0 = Math.floor(y0 / ALIGN) * ALIGN;
  const w = Math.ceil((x1 + 1 - x0) / ALIGN) * ALIGN, d = Math.ceil((y1 + 1 - y0) / ALIGN) * ALIGN, h = Math.ceil((z1 + 1) / ALIGN) * ALIGN;
  const col = new Uint8Array(w * d * h);
  for (let z = 0; z <= z1; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) col[x + w * (y + d * z)] = g[x + x0 + GW * (y + y0 + GD * z)];
  return { w, d, h, col, ox: CX * Q - x0, oy: CY * Q - y0 };
}

/** A volume of colours (rgb, with a count of zero where empty) at 1/f the grain: a cell is filled if enough of it was, in the commonest colour. */
function coarser(v, f) {
  const w = v.w / f, d = v.d / f, h = v.h / f, rgb = new Uint8Array(w * d * h * 3), on = new Uint8Array(w * d * h), need = Math.max(1, Math.round(f * f * f * 0.3));
  for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
    const tally = new Map();
    let n = 0, best = 0, pick = -1;
    for (let c = 0; c < f; c++) for (let b = 0; b < f; b++) for (let a = 0; a < f; a++) {
      const i = x * f + a + v.w * (y * f + b + v.d * (z * f + c));
      if (!v.on[i]) continue;
      n++;
      const key = (v.rgb[i * 3] << 16) | (v.rgb[i * 3 + 1] << 8) | v.rgb[i * 3 + 2], k = (tally.get(key) || 0) + 1;
      tally.set(key, k);
      if (k > best) { best = k; pick = key; }
    }
    if (n < need) continue;
    const o = x + w * (y + d * z);
    on[o] = 1; rgb[o * 3] = pick >> 16; rgb[o * 3 + 1] = (pick >> 8) & 255; rgb[o * 3 + 2] = pick & 255;
  }
  return { w, d, h, rgb, on, ox: v.ox / f, oy: v.oy / f };
}

// one pass of a box blur of half-width r along an axis: lines of `len` cells `st` apart, their starts at u*s1 + v*s2
function box(src, dst, len, st, n1, s1, n2, s2, r) {
  const inv = 1 / (2 * r + 1);
  for (let v = 0; v < n2; v++) for (let u = 0; u < n1; u++) {
    const o = u * s1 + v * s2;
    let s = 0;
    for (let k = 0; k <= r && k < len; k++) s += src[o + k * st];
    for (let i = 0; i < len; i++) {
      dst[o + i * st] = s * inv;
      const add = i + r + 1, rem = i - r;
      if (add < len) s += src[o + add * st];
      if (rem >= 0) s -= src[o + rem * st];
    }
  }
}
const AO_DIRS = [[0, 0, 1], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1], [-1, 1, 1], [1, -1, 1], [-1, -1, 1], [2, 0, 1], [-2, 0, 1], [0, 2, 1], [0, -2, 1]];
/**
 * What the portrait wants of a volume: for every voxel its colour, darkened a little where it is shut in
 * (under a hat's brim, between arm and body), and a soft normal from the voxels around it. r is the blur's
 * half-width and the stride of the search for what shuts a voxel in: the grain, in voxels to the unit.
 */
function light(v, r) {
  const { w, d, h } = v, wd = w * d, n = wd * h;
  let a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = v.on[i];
  // twice over with a box is a tent
  for (let pass = 0; pass < 2; pass++) { box(a, b, w, 1, d, w, h, wd, r); [a, b] = [b, a]; }
  for (let pass = 0; pass < 2; pass++) { box(a, b, d, w, w, 1, h, wd, r); [a, b] = [b, a]; }
  for (let pass = 0; pass < 2; pass++) { box(a, b, h, wd, w, 1, d, w, r); [a, b] = [b, a]; }
  const occ = a, col = new Uint8Array(n * 4), nrm = new Uint8Array(n * 4);
  for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
    const i = x + w * (y + d * z);
    if (!v.on[i]) continue;
    const gx = (x < w - 1 ? occ[i + 1] : 0) - (x > 0 ? occ[i - 1] : 0), gy = (y < d - 1 ? occ[i + w] : 0) - (y > 0 ? occ[i - w] : 0),
      gz = (z < h - 1 ? occ[i + wd] : 0) - (z > 0 ? occ[i - wd] : occ[i]), l = Math.hypot(gx, gy, gz);
    const nx = l < 1e-4 ? 0 : -gx / l, ny = l < 1e-4 ? 0 : -gy / l, nz = l < 1e-4 ? 1 : -gz / l;
    // the light has five steps: the low bits are only weight (as tools/build_assets.py's fine strips)
    nrm[i * 4] = (Math.round((nx * 0.5 + 0.5) * 255) & 0xF8) | 4; nrm[i * 4 + 1] = (Math.round((ny * 0.5 + 0.5) * 255) & 0xF8) | 4;
    nrm[i * 4 + 2] = (Math.round((nz * 0.5 + 0.5) * 255) & 0xF8) | 4; nrm[i * 4 + 3] = 255;
    let shut = 0;
    for (const [dx, dy, dz] of AO_DIRS) for (let e = 1; e <= 3; e++) {
      const xx = x + dx * e * r, yy = y + dy * e * r, zz = z + dz * e * r;
      if (xx >= 0 && xx < w && yy >= 0 && yy < d && zz < h && v.on[xx + w * (yy + d * zz)]) shut++;
    }
    const k = 1 - 0.34 * shut / (AO_DIRS.length * 3);
    col[i * 4] = Math.round(v.rgb[i * 3] * k); col[i * 4 + 1] = Math.round(v.rgb[i * 3 + 1] * k); col[i * 4 + 2] = Math.round(v.rgb[i * 3 + 2] * k); col[i * 4 + 3] = 255;
  }
  return { ...v, col, nrm };
}

// ---------------------------------------------------------------------------
// Strips: every figure's slices packed close on one sheet, as the ships' fine models are
// ---------------------------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function png(w, h, rgba) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Pack the figures of one grain: { aw, ah, col, nrm (rgba sheets), figs: { name: { o, rects } } }. */
function pack(vols) {
  const boxes = [];
  for (const [name, v] of vols) for (let z = 0; z < v.h; z++) {
    let x0 = v.w, x1 = -1, y0 = v.d, y1 = -1;
    for (let y = 0; y < v.d; y++) for (let x = 0; x < v.w; x++) if (v.on[x + v.w * (y + v.d * z)]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 >= 0) boxes.push({ name, v, z, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  const area = boxes.reduce((s, b) => s + (b.w + 1) * (b.h + 1), 0), aw = Math.max(...boxes.map((b) => b.w), Math.ceil(Math.sqrt(area) * 1.08));
  boxes.sort((a, b) => b.h - a.h);      // tallest first, on shelves
  let ax = 0, ay = 0, shelf = 0;
  for (const b of boxes) {
    if (ax + b.w > aw) { ax = 0; ay += shelf + 1; shelf = 0; }
    b.ax = ax; b.ay = ay; ax += b.w + 1; shelf = Math.max(shelf, b.h);
  }
  const ah = ay + shelf, col = new Uint8Array(aw * ah * 4), nrm = new Uint8Array(aw * ah * 4), figs = {};
  for (const [name, v] of vols) figs[name] = { o: [v.ox, v.oy], rects: new Array(v.h).fill(null) };
  for (const b of boxes) {
    figs[b.name].rects[b.z] = [b.ax, b.ay, b.x, b.y, b.w, b.h];
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
      const i = (b.x + x + b.v.w * (b.y + y + b.v.d * b.z)) * 4, o = (b.ax + x + aw * (b.ay + y)) * 4;
      for (let k = 0; k < 4; k++) { col[o + k] = b.v.col[i + k]; nrm[o + k] = b.v.nrm[i + k]; }
    }
  }
  for (const f of Object.values(figs)) while (f.rects.length && !f.rects[f.rects.length - 1]) f.rects.pop();
  return { aw, ah, col, nrm, figs };
}

/** A sheet of the figures turned four ways, to look them over: each voxel a little block, the nearer drawn later. */
function preview(vols, file) {
  const S = 3, CELL = 130 * S / 2, TALL = 150 * S / 2 + 40, yaws = [0.5, 2.2, 3.6, 5.2];
  const W = CELL * yaws.length, H = TALL * vols.length, out = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) out.set([27, 84, 122, 255], i * 4);
  const sun = [-0.55, -0.5, 0.67];
  vols.forEach(([, v], row) => yaws.forEach((yaw, k) => {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cx = k * CELL + CELL / 2, cy = row * TALL + TALL - 30, list = [];
    for (let z = 0; z < v.h; z++) for (let y = 0; y < v.d; y++) for (let x = 0; x < v.w; x++) {
      const i = x + v.w * (y + v.d * z);
      if (!v.on[i]) continue;
      const u = x + 0.5 - v.ox, w = y + 0.5 - v.oy;
      list.push([z + (u * sn + w * cs) * 0.01, u * cs - w * sn, (u * sn + w * cs) * 0.75 - z, i]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (const [, sx, sy, i] of list) {
      const n = [0, 1, 2].map((q) => v.nrm[i * 4 + q] / 127.5 - 1), wx = n[0] * cs - n[1] * sn, wy = n[0] * sn + n[1] * cs;
      const lam = wx * sun[0] + wy * sun[1] + n[2] * sun[2], t = lam > 0.6 ? 1.12 : lam > 0.25 ? 1 : lam > -0.1 ? 0.84 : 0.7;
      const px = Math.round(cx + sx * S / 2), py = Math.round(cy + sy * S / 2);
      for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
        const X = px + a, Y = py - b;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        for (let q = 0; q < 3; q++) out[(X + W * Y) * 4 + q] = Math.min(255, v.col[i * 4 + q] * t);
      }
    }
  }));
  writeFileSync(file, png(W, H, out));
}

// ---------------------------------------------------------------------------
async function main() {
  const want = new Set();
  for (const f of readdirSync(HD)) {
    if (!f.endsWith('.js') || f === 'crew.js') continue;
    const { default: ship } = await import(pathToFileURL(path.join(HD, f)).href);
    for (const c of ship.hull.crew || []) want.add(c[4]);
  }
  const names = [...want].sort();
  if (!names.length) throw new Error('No crew found in assets/hd: build the fine models first (python3 tools/build_assets.py --fine)');
  const g = new Uint8Array(GW * GD * GH), fine = [];
  for (const name of names) {
    const who = cast(name), pal = palette(who.pal);
    carve(g, who);
    const c = crop(g), n = c.w * c.d * c.h, rgb = new Uint8Array(n * 3), on = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (c.col[i]) { const p = pal[c.col[i]]; if (!p) throw new Error(`${name}: colour ${c.col[i]} is not in the palette`); on[i] = 1; rgb.set(p.map(Math.round), i * 3); }
    fine.push([name, { w: c.w, d: c.d, h: c.h, rgb, on, ox: c.ox, oy: c.oy }]);
  }
  // A hand stands 9 units, a little over the game's seven-voxel sailor, whose bulk a lifelike figure lacks: that height sets the grain.
  const tall = Math.max(...fine.filter(([n]) => n.startsWith('hand')).map(([, v]) => { let z = v.h; while (z > 0 && !v.on.subarray(v.w * v.d * (z - 1), v.w * v.d * z).some(Boolean)) z--; return z; }), 1);
  const vs = 9 / tall, lods = [];
  let bytes = 0;
  for (const [n, f] of [[0, 1], [1, 2], [2, 4], [3, 8]]) {
    const vols = fine.map(([name, v]) => [name, light(f === 1 ? v : coarser(v, f), Math.max(1, Math.round(Q / f)))]);
    const sheet = pack(vols);
    for (const [file, data] of [[`crew${n}.png`, sheet.col], [`crew${n}_n.png`, sheet.nrm]]) { const buf = png(sheet.aw, sheet.ah, data); writeFileSync(path.join(HD, file), buf); bytes += buf.length; }
    lods.push({ file: `assets/hd/crew${n}.png`, normals: `assets/hd/crew${n}_n.png`, vs: +(vs * f).toFixed(5), figs: sheet.figs });
    console.log(`crew${n}: ${names.length} figures, ${sheet.aw}x${sheet.ah}, a voxel ${(vs * f).toFixed(3)} units`);
    const at = process.argv.indexOf('--preview');
    if (at > 0 && n < 2) preview(vols, process.argv[at + 1].replace(/(\.png)?$/, `${n}.png`));
  }
  writeFileSync(path.join(HD, 'crew.js'),
    '// Generated by tools/build_crew.mjs: a ship\'s company as sprite stacks. lods are the same figures\n'
    + '// at four grains, finest first: vs is the units (half art px) to a voxel, and for each figure o is where the middle of its\n'
    + '// feet is in a slice (voxels) and rects, for each slice from the deck up, [x and y in the strip, x and y in the slice,\n'
    + '// width, height] of what is set in it, or null. A figure faces +y.\n'
    + 'export default ' + JSON.stringify({ lods }) + ';\n');
  console.log(`${names.join(', ')}\n${(bytes / 1e6).toFixed(2)} MB`);
}
main();
