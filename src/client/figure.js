/**
 * People ashore, carved as sprite stacks: the "lifelike" captain of the character studies (version D of the
 * Captain fidelity variations): cut from voxels half the unit, built close to a real person's proportions, with a
 * face, fingers, buttons and a tricorne. Here the same body is dressed for each person at the cove: the captain in
 * her coat, and the five traders as their portraits show them (assets/traders/), in shirt sleeves, waistcoats and
 * aprons, headscarves, beards and hats.
 *
 * Each person is carved once per frame of each of their animations (idle, and walk for the captain) and the frames
 * are kept as small slice strips for the renderer, each cropped to what it fills: carve(outfit, anim) gives the
 * frames, stackOf(renderer, frame) makes one a stack texture.
 *
 * The figure's front is +y and its feet stand on z = 0, as in the studies. A unit is the studies' unit: the figure is
 * about 57 units tall, cut two voxels to the unit.
 */

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const frac = (v) => v - Math.floor(v);

/** Voxels to the unit, and the build (each part's stretch: across, front to back, along its length). */
export const Q = 2;
const BD = { leg: [0.86, 0.86, 1.54], foot: [0.86, 0.9, 0.95], body: [0.92, 0.86, 1.3], arm: [0.8, 0.8, 1.46], hand: 0.8, head: 0.8, gear: 1.25 };

// The block the figure is carved in, in units, and its size in voxels
const UW = 104, UD = 112, UH = 96, CX = 52, CY = 48;
const GW = UW * Q, GD = UD * Q, GH = UH * Q;
const THIGH = 8.5, SHIN = 9.5, ARM = 5.6;
export const IDLE_N = 12, WALK_N = 8, IDLE_FPS = 7, WALK_T = 0.86;

/** The colors a figure is painted in. Each has a darker twin (DK) for seams, folds and strands. */
const C = { SKIN: 1, LID: 2, HAIR: 3, HAT: 4, TRIM: 5, COAT: 6, FACING: 7, VEST: 8, SHIRT: 9, BREECHES: 10, BOOT: 11, CUFF: 12,
  STRAP: 13, SASH: 14, EYE: 15, FEATHER: 16, RIBBON: 17, SCAB: 18, STEEL: 19, GUNWOOD: 20, IRON: 21, WHITE: 22,
  APRON: 23, SCARF: 24, KERCHIEF: 25 };
const DARK = 28, DK = (c) => c + DARK;
const GEAR = { STEEL: '#cfd8df', GUNWOOD: '#74482a', IRON: '#50545e', WHITE: '#f6f0e2' };

/**
 * Who is who at the cove. pal: their colors. coat: a long coat with skirts and cuffs (else shirt sleeves, rolled up);
 * vest: a waistcoat over the shirt; apron: a leather apron; kerchief: a neckerchief instead of a cravat;
 * hat: tricorne, scarf or none; hair: queue (tied back with a ribbon), long, curly or crop; beard: 0 none, 1 short,
 * 2 a long one. hilt: a sword at the hip. plume: a feather in the tricorne.
 */
export const OUTFITS = {
  captain: {
    coat: true, hat: 'tricorne', hair: 'queue', beard: 0, epaulettes: 0, baldric: 1, sashTail: 1, cuffTrim: 1, hatTrim: 1, hilt: true, plume: true,
    pal: { SKIN: '#dca27c', LID: '#b2775a', HAIR: '#3a2620', HAT: '#1f1c22', TRIM: '#e0ac36', COAT: '#7c2326', FACING: '#2a2226', VEST: '#2a2226',
      SHIRT: '#f6eedc', BREECHES: '#3a3036', BOOT: '#2d2828', CUFF: '#5a3a24', STRAP: '#5a3820', SASH: '#b3322a', EYE: '#3a2620', FEATHER: '#f4eede', RIBBON: '#7c2326', SCAB: '#2c2020' },
  },
  mara: {
    coat: false, apron: true, kerchief: true, hat: 'none', hair: 'crop', beard: 0, baldric: 0,
    pal: { SKIN: '#d89c78', LID: '#ad7356', HAIR: '#2e2420', HAT: '#2e2420', TRIM: '#b08a4a', COAT: '#e6d9bc', FACING: '#e6d9bc', VEST: '#e6d9bc',
      SHIRT: '#e6d9bc', BREECHES: '#5c4a3a', BOOT: '#3a2c24', CUFF: '#3a2c24', STRAP: '#4a3020', SASH: '#4a3020', EYE: '#3a2620', APRON: '#7a4e2c', KERCHIEF: '#9e2e26', RIBBON: '#9e2e26', SCAB: '#2c2020' },
  },
  inez: {
    coat: false, vest: true, kerchief: false, hat: 'scarf', hair: 'curly', beard: 0, baldric: 0,
    pal: { SKIN: '#a86a48', LID: '#80503a', HAIR: '#1e1614', HAT: '#1e1614', TRIM: '#c99a44', COAT: '#efe4c8', FACING: '#5a3820', VEST: '#5a3820',
      SHIRT: '#efe4c8', BREECHES: '#6a2a26', BOOT: '#3a2a20', CUFF: '#3a2a20', STRAP: '#3e2818', SASH: '#3e2818', EYE: '#2a1a14', SCARF: '#b3322a', RIBBON: '#b3322a', SCAB: '#2c2020' },
  },
  elias: {
    coat: true, hat: 'tricorne', hair: 'crop', beard: 1, epaulettes: 0, baldric: 0, sashTail: 0, cuffTrim: 1, hatTrim: 1, kerchief: true, plume: false,
    pal: { SKIN: '#6e432c', LID: '#52301e', HAIR: '#b9b4ae', HAT: '#1c2032', TRIM: '#d6a640', COAT: '#22345c', FACING: '#22345c', VEST: '#e8dfc8',
      SHIRT: '#f2ead8', BREECHES: '#2a2c36', BOOT: '#22201f', CUFF: '#3a3432', STRAP: '#3a2a20', SASH: '#2a2226', EYE: '#2a1a14', KERCHIEF: '#8e2a26', RIBBON: '#1c2032', SCAB: '#2c2020' },
  },
  nessa: {
    coat: false, vest: true, kerchief: true, hat: 'none', hair: 'long', beard: 0, baldric: 0,
    pal: { SKIN: '#e8b28e', LID: '#c08a6a', HAIR: '#b14e26', HAT: '#b14e26', TRIM: '#c99a44', COAT: '#ece2c8', FACING: '#3d5e34', VEST: '#3d5e34',
      SHIRT: '#ece2c8', BREECHES: '#4a3e30', BOOT: '#33281f', CUFF: '#33281f', STRAP: '#3e2818', SASH: '#3e2818', EYE: '#3a5a3a', KERCHIEF: '#a4302a', RIBBON: '#a4302a', SCAB: '#2c2020' },
  },
  tom: {
    coat: true, hat: 'tricorne', hair: 'long', beard: 2, epaulettes: 0, baldric: 1, sashTail: 0, cuffTrim: 0, hatTrim: 0, kerchief: true, plume: false,
    pal: { SKIN: '#d2a080', LID: '#a8785e', HAIR: '#e4e0d8', HAT: '#4a3628', TRIM: '#a08050', COAT: '#4e3a2c', FACING: '#3a2c22', VEST: '#6a5a40',
      SHIRT: '#d8cdb4', BREECHES: '#3a3028', BOOT: '#2a221e', CUFF: '#3a2c22', STRAP: '#3a2a1c', SASH: '#3a2a1c', EYE: '#2a1a14', KERCHIEF: '#7a2a24', RIBBON: '#4a3628', SCAB: '#2c2020' },
  },
};

// ---------------------------------------------------------------------------
// Frames (a rotation, row-major 3x3, and a translation; for painting, a stretch along the frame's own axes)
// ---------------------------------------------------------------------------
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

/** Paint the voxels whose centers fall in a shape given in a frame's own coordinates. fn returns a color, or 0. */
function put(g, M, [lo, hi, fn]) {
  const s = M.s || ONE, r = M.r, t = M.t;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let k = 0; k < 8; k++) {
    const p = xf(M, (k & 1 ? hi[0] : lo[0]) * s[0], (k & 2 ? hi[1] : lo[1]) * s[1], (k & 4 ? hi[2] : lo[2]) * s[2]);
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
  }
  x0 = Math.max(0, Math.floor(x0 * Q)); y0 = Math.max(0, Math.floor(y0 * Q)); z0 = Math.max(0, Math.floor(z0 * Q));
  x1 = Math.min(GW - 1, Math.ceil(x1 * Q)); y1 = Math.min(GD - 1, Math.ceil(y1 * Q)); z1 = Math.min(GH - 1, Math.ceil(z1 * Q));
  if (x1 < x0 || y1 < y0 || z1 < z0) return;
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
const h2 = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return (h ^ (h >>> 16)) >>> 0; };

const onSkull = (x, y, z) => (x / 4.6) ** 2 + (y / 4.5) ** 2 + (z / 4.9) ** 2 <= 1;
const BR = 3.7, S3 = TAU / 3;
const shoulder = (o) => (o.hair === 'long' && o.coat ? 6.1 : 6.5);
/** The lengths that follow from the build. */
const dims = (o) => ({ hip: 18 * BD.leg[2], thigh: THIGH * BD.leg[2], shin: SHIN * BD.leg[2], legX: 2.9 * BD.body[0], shX: shoulder(o) * BD.body[0],
  shZ: 10.4 * BD.body[2], arm: ARM * BD.arm[2], headZ: 14 * BD.body[2] + 4.3 * BD.head });
const strand = (x, y, z) => ((Math.floor(Math.atan2(x, -y) * 5 + z * 0.45) & 1) ? C.HAIR : DK(C.HAIR));
/** Curls: little knots of hair, light and dark. */
const curl = (x, y, z) => ((h2(Math.floor(x * 1.6 + 40), Math.floor(y * 1.6 + 40) * 97 + Math.floor(z * 1.6 + 40)) & 3) ? C.HAIR : DK(C.HAIR));

/** The body: a coat over a waistcoat, or shirt sleeves (with a waistcoat or an apron), the belt, the sword's hilt. */
function paintTorso(g, o, by, dz) {
  const B = sc(TR(CX, CY + by, dims(o).hip + dz), BD.body);
  put(g, B, ellipsoid([0, 0, 0.3], [5.2, 3.5, 2.7], C.BREECHES));
  const slim = o.hair === 'long' && o.coat ? 0.35 : 0;
  put(g, B, [[-7.5, -6, -0.5], [7.5, 6, 12.7], (x, y, z) => {
    const u = clamp(z / 12, 0, 1), ax = Math.abs(x);
    const a = 4.9 + Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5) - (u > 0.85 ? (u - 0.85) * 5 : 0) - slim;
    const b = 3.3 + 0.6 * u, q = pw(x / a, 3) + pw(y / b, 3);
    if (q > 1) return 0;
    const front = y > 0.6;
    // at the throat: a neckerchief, or the ruffles of the cravat
    if (front && ax < 1.7 && z > 9.6) return o.kerchief ? (z > 10.6 ? DK(C.KERCHIEF) : C.KERCHIEF) : (Math.floor(z * 1.4) & 1) ? DK(C.SHIRT) : C.SHIRT;
    if (o.baldric && q > 0.4 && Math.abs(x - (z - 6.5)) < 1.25) {                         // from the right shoulder to the sword at the left hip
      if (front && Math.abs(z - 8.4) < 0.75) return Math.abs(z - 8.4) < 0.3 && Math.abs(x - (z - 6.5)) < 0.6 ? DK(C.STRAP) : C.TRIM;
      return Math.abs(x - (z - 6.5)) > 0.8 ? DK(C.STRAP) : C.STRAP;
    }
    if (o.apron) {
      // a leather apron from the chest down, on straps over the shoulders
      if (front && ax < 3.4 && z < 8.6) return ax > 3.0 || z > 8.2 ? DK(C.APRON) : (Math.abs(x + 1.6) < 0.9 && Math.abs(z - 5.2) < 0.9 ? DK(C.APRON) : C.APRON);
      if (q > 0.35 && Math.abs(ax - 2.6) < 0.5 && z >= 8.6) return DK(C.APRON);
    }
    if (!o.coat) {
      if (o.vest) {
        if (front && ax < 1.0 && z > 4) return C.SHIRT;                                   // the shirt where the waistcoat is open
        if (front && Math.abs(ax - 1.35) < 0.3 && frac(z / 1.5) < 0.36 && z < 9) return C.TRIM;
        if (ax > 3.9 && z > 7.5) return C.SHIRT;                                          // the shirt's shoulders
        return ax > 3.6 || (y < -0.6 && ax < 0.3) ? DK(C.VEST) : C.VEST;
      }
      if (ax > 2.8 && Math.abs(z - 4 - 0.4 * (ax - 2.8)) < 0.3 && q > 0.5) return DK(C.SHIRT);      // folds of a loose shirt
      if (front && ax < 0.3 && z > 7.5) return DK(C.SHIRT);
      return C.SHIRT;
    }
    if (front && ax < 2.3) {
      if (ax < 0.5 && frac(z / 1.5) < 0.36) return C.TRIM;                                  // a row of small buttons
      return ax > 1.85 ? DK(C.VEST) : C.VEST;
    }
    if (front && ax < 3.5) {
      if (q > 0.45 && Math.abs(ax - 2.9) < 0.32 && frac(z / 2 + 0.2) < 0.26 && z < 9.8) return C.TRIM;      // buttons down each lapel
      return ax > 3.2 ? DK(C.FACING) : C.FACING;
    }
    if (y < -0.6 && ax < 0.3 && z < 10) return DK(C.COAT);                                 // the seam down the back
    if (y < -0.6 && Math.abs(ax - 1.7) < 0.42 && Math.abs(z - 3.1) < 0.42 && q > 0.4) return C.TRIM;
    if (ax > 3.3 && Math.abs(z - 3.4 - 0.5 * (ax - 3.3)) < 0.28 && q > 0.5) return DK(C.COAT);
    if (ax > 3.3 && Math.abs(z - 5.6 - 0.3 * (ax - 3.3)) < 0.26 && y > -1 && q > 0.5) return DK(C.COAT);
    return C.COAT;
  }]);
  put(g, B, [[-7, -5.5, 0], [7, 5.5, 2.2], (x, y, z) => {                                 // the belt, its buckle open
    if (pw(x / 5.6, 3) + pw(y / 4.1, 3) > 1) return 0;
    if (y > 2 && Math.abs(x) < 1.5 && z > 0.2 && z < 2.0) return Math.abs(x) < 0.85 && z > 0.75 && z < 1.45 ? C.SASH : C.TRIM;
    return z < 0.45 || z > 1.8 ? DK(C.SASH) : C.SASH;
  }]);
  if (o.hilt) {
    put(g, B, capsule([-6.0, 1.6, 1.2], [-5.7, 3.3, 2.7], 0.85, 0.85, (t) => (t > 0.72 ? C.TRIM : C.SCAB)));
    put(g, B, ellipsoid([-6.0, 1.3, 1.0], [1.4, 1.7, 1.3], C.TRIM));
  }
  const top = o.coat ? C.COAT : o.vest ? C.SHIRT : C.SHIRT;
  for (const s of [-1, 1]) put(g, B, ellipsoid([s * (shoulder(o) - 0.4), 0, 11.2], [2.1, 2.3, 0.95], !o.epaulettes ? top
    : (x, y, z) => (z < 0.25 && (x / 2.1) ** 2 + (y / 2.3) ** 2 > 0.5 && (Math.floor(Math.atan2(y, x) * 4.5) & 1) ? DK(C.TRIM) : C.TRIM)));
  put(g, B, capsule([0, 0, 11.4], [0, 0, 14], 2.0, 1.9, C.SKIN));
  if (o.coat) put(g, B, [[-3.4, -3.4, 11.0], [3.4, 1.4, 13.0], (x, y, z) => {             // a standing collar, open at the throat
    const r = Math.hypot(x, y * 1.05);
    return r > 2.0 && r < 3.1 && y < 1.0 ? (z > 12.4 ? C.FACING : C.COAT) : 0;
  }]);
  if (o.kerchief) put(g, B, [[-3.2, -3.2, 11.0], [3.2, 3.4, 12.6], (x, y, z) => {          // the neckerchief, knotted at the front
    const r = Math.hypot(x, y);
    if (r > 2.0 && r < 2.9) return z > 12.0 ? DK(C.KERCHIEF) : C.KERCHIEF;
    return y > 1.8 && Math.abs(x) < 1.1 && z < 11.9 ? DK(C.KERCHIEF) : 0;
  }]);
  else put(g, B, ellipsoid([0, 1.7, 11.6], [2.0, 1.7, 1.7], (x, y, z) => ((Math.floor(z * 1.4 + 9) & 1) ? DK(C.SHIRT) : C.SHIRT)));
}

/** The head: the face, the hair, the beard, and a tricorne or a headscarf. */
function paintHead(g, o, blink, at) {
  const Hd = sc(at, uni(BD.head));
  const bare = o.hat !== 'tricorne';
  put(g, Hd, ellipsoid([0, 0, 0], [4.6, 4.5, 4.9], (x, y, z) => {
    const hair = z > 2.2 || y < -1.2 || (Math.abs(x) > 3.3 && y < 1.6 && z > -1.8);
    if (!hair) return C.SKIN;
    if (o.hair === 'crop' && bare && z < 2.2 && y > -2.8 && z < -0.2) return C.SKIN;       // cut short above the ears
    return o.hair === 'curly' ? curl(x, y, z) : strand(x, y, z);
  }));
  // the face, laid out in whole voxels counted from the middle of the brow: an eye is three across and two tall
  const vs = 1 / (Q * BD.head), eye = Math.floor(1.75 / vs), row = Math.floor(-0.45 / vs), lip = Math.floor(-3.3 / vs);
  for (const s of [-1, 1]) put(g, Hd, ellipsoid([s * 4.45, 0.3, -0.8], [0.8, 1.0, 1.45], C.SKIN));      // ears
  put(g, Hd, ellipsoid([0, 1.7, -2.7], [3.45, 3.0, 2.5], C.SKIN));                        // a jaw
  put(g, Hd, ellipsoid([0, 4.6, -0.7], [0.8, 1.05, 1.45], (x, y, z) => (z < -1.0 && y < 0.3 ? C.LID : C.SKIN)));      // the nose
  put(g, Hd, [[-3.6, 2.9, -3.6], [3.6, 5, 2.2], (x, y, z) => {
    if (!onSkull(x, y, z)) return 0;
    const i = Math.floor(Math.abs(x) / vs), k = Math.floor(z / vs);
    if (i >= eye - 1 && i <= eye + 2 && k === row + (i < eye ? 4 : 3)) return DK(C.HAIR);   // the brow
    if (i >= eye - 1 && i <= eye + 1 && (k === row || k === row + 1)) {
      if (blink) return k === row ? C.LID : 0;
      return i === eye ? C.EYE : C.WHITE;
    }
    if (!o.beard && k === lip && i <= 1) return C.LID;                                    // the mouth
    return 0;
  }]);
  const hair = o.hair === 'curly' ? curl : strand;
  if (o.beard) {
    put(g, Hd, [[-4.6, -0.3, -6.2], [4.6, 5.6, -0.6], (x, y, z) => {
      if ((x / 4.4) ** 2 + ((y - 1.2) / 4.0) ** 2 + ((z + 2.9) / 2.9) ** 2 > 1) return 0;
      return z > -1.7 && Math.abs(x) < 2.7 && y > 2 ? 0 : hair(x, -y, z);
    }]);
    put(g, Hd, [[-2.4, 3.4, -2.3], [2.4, 5.0, -1.4], () => C.HAIR]);                     // moustache
    if (o.beard > 1) put(g, Hd, capsule([0, 3.3, -4.6], [0, 4.0, -9.4], 2.4, 0.9, (t, x, y, z) => hair(x, -y, z)));
  }
  if (o.hair === 'curly') {
    // a mass of curls round the back and sides of the head
    put(g, Hd, [[-6, -6.5, -6], [6, 3, 4.5], (x, y, z) => {
      const q = (x / 5.6) ** 2 + ((y + 1.2) / 5.4) ** 2 + ((z + 0.4) / 5.2) ** 2;
      if (q > 1 || (y > 0.8 && z < 2.5) || (y > -0.2 && Math.abs(x) < 3.9 && z < 1.5)) return 0;
      return (h2(Math.floor(x * 2 + 50), Math.floor(y * 2 + 50) * 131 + Math.floor(z * 2 + 50)) & 7) === 0 ? 0 : curl(x, y, z);
    }]);
  }
  if (o.hat === 'tricorne') {
    // a round crown on a three-cornered brim, its point over the brow and its sides turned up
    put(g, Hd, [[-9, -9, BR - 0.5], [9, 9, BR + 5.2], (x, y, z) => {
      const r = Math.hypot(x, y), zc = z - BR;
      if (zc > 0.2 && zc < 4.7) { const rr = zc < 3 ? 4.0 : 4.0 * Math.sqrt(Math.max(0, 1 - ((zc - 3) / 1.7) ** 2)); if (r < rr) return C.HAT; }
      const th = Math.atan2(x, y), ph = (((th % S3) + S3) % S3) - Math.PI / 3;
      const edge = 5.1 - r * Math.cos(ph);
      if (edge < 0 || r > 7.9 - 1.5 * Math.max(0, Math.cos(th))) return 0;
      const up = edge < 2.4 ? (2.4 - edge) * 1.25 : 0;
      if (zc < up - 0.3 || zc > up + 1.5) return 0;
      return o.hatTrim && edge < 0.7 && zc > up + 0.4 ? C.TRIM : (edge < 0.5 ? DK(C.HAT) : C.HAT);
    }]);
    if (o.plume) put(g, Hd, ellipsoid([-4.5, 2.6, BR + 2.3], [1.0, 1.0, 1.35], (x, y, z) => (x * x + y * y + z * z < 0.36 ? C.TRIM : Math.hypot(x, y, z) > 0.85 ? C.WHITE : C.RIBBON)));
  } else if (o.hat === 'scarf') {
    // a headscarf over the hair, knotted at the back of the head
    put(g, Hd, ellipsoid([0, -0.5, 1.2], [5.0, 5.1, 4.5], (x, y, z) => {
      if (z < 0.9 - 0.35 * Math.max(0, -y)) return 0;
      return (Math.floor((x + z) * 0.9) & 1) && z < 4 ? DK(C.SCARF) : C.SCARF;
    }));
    put(g, Hd, capsule([0, -4.8, 0.8], [0.9, -6.6, -3.2], 1.3, 0.7, C.SCARF));
    put(g, Hd, capsule([0, -4.8, 0.8], [-1.0, -6.0, -2.4], 1.1, 0.6, DK(C.SCARF)));
  }
}

// ---------------------------------------------------------------------------
// Poses
// ---------------------------------------------------------------------------
const base = () => ({
  leg: [{ thigh: 0.02, knee: 0.03 }, { thigh: -0.02, knee: 0.03 }],
  arm: [{ yaw: 0, swing: 0.06, splay: 0.18, elbow: 0.28, sy: 0 }, { yaw: 0, swing: 0.02, splay: 0.18, elbow: 0.22, sy: 0 }],
  headLift: 0, armLift: 0, headY: 0, bodyY: 0,
  skirt: 0, skirtX: 0, tail: 0, tailY: 0, feather: 0, featherZ: 0, sword: 0, blink: false,
});
const isObj = (v) => v !== null && typeof v === 'object';
function merge(a, b) {
  if (Array.isArray(a)) return a.map((v, i) => (b && b[i] !== undefined ? merge(v, b[i]) : merge(v)));
  if (isObj(a)) {
    const out = {};
    for (const k in a) out[k] = b && b[k] !== undefined ? merge(a[k], b[k]) : merge(a[k]);
    if (b) for (const k in b) if (!(k in a)) out[k] = merge(b[k]);
    return out;
  }
  return b !== undefined ? b : a;
}
const half = (v) => Math.round(v * 2) / 2;
function idlePose(f, n) {
  const t = f / n * TAU;
  return merge(base(), {
    headLift: Math.sin(t) > 0.15 ? 1 : 0, armLift: Math.sin(t - 0.9) > 0.15 ? 1 : 0,
    skirt: Math.sin(t - 1.6) > 0.5 ? 0.9 : 0, tail: half(0.5 * Math.sin(t - 1.6)),
    feather: half(0.6 * Math.sin(t - 1.1)), blink: f === n - 3 });
}
function walkPose(f, n) {
  const p = f / n * TAU, s = Math.sin(p), c = Math.cos(p), A = 0.46;
  return merge(base(), {
    leg: [{ thigh: A * s, knee: 0.14 + 0.95 * Math.pow(Math.max(0, c), 1.3) }, { thigh: -A * s, knee: 0.14 + 0.95 * Math.pow(Math.max(0, -c), 1.3) }],
    arm: [{ swing: -0.6 * s, splay: 0.14, elbow: 0.35 + 0.3 * Math.max(0, -s) }, { swing: 0.6 * s, splay: 0.14, elbow: 0.35 + 0.3 * Math.max(0, s) }],
    headY: 1,
    skirt: -1.3 + 0.6 * Math.cos(2 * p + 0.8), skirtX: 0.6 * Math.sin(p - 0.8), tail: 0.9 * Math.sin(p - 0.9), tailY: -0.8,
    feather: 0.6 * Math.sin(2 * p - 1), featherZ: -0.4 + 0.5 * Math.cos(2 * p - 1), sword: Math.sin(p + 0.6) });
}

/** Where the joints are for a pose, the hips dropped so the lower foot stands on the ground. */
function rig(o, P) {
  const D = dims(o);
  const legM = (s, dz) => {
    const L = P.leg[s > 0 ? 1 : 0];
    const hip = chain(TR(CX + s * D.legX, CY + P.bodyY, D.hip + dz), RX(L.thigh)), knee = chain(hip, TR(0, 0, -D.thigh), RX(-L.knee));
    return [hip, knee, chain(knee, TR(0, 0, -D.shin))];
  };
  let low = 1e9;
  for (const s of [-1, 1]) { const ankle = legM(s, 0)[2]; for (const [x, y] of [[-1.9, -2.2], [1.9, -2.2], [-1.9, 4], [1.9, 4]]) low = Math.min(low, xf(ankle, x * BD.foot[0], y * BD.foot[1], 0)[2]); }
  const dz = Math.round(-low * Q) / Q;
  const B = TR(CX, CY + P.bodyY, D.hip + dz);
  const arms = [-1, 1].map((s) => {
    const A = P.arm[s > 0 ? 1 : 0];
    const at = [CX + s * D.shX, CY + P.bodyY, D.hip + dz + P.armLift + D.shZ + A.sy];
    const sh = chain(TR(...at), RZ(s * A.yaw), RX(A.swing), RY(-s * A.splay));
    const el = chain(sh, TR(0, 0, -D.arm), RX(A.elbow));
    return { sh, el, hand: chain(el, TR(0, 0.2, -D.arm)) };
  });
  return { D, dz, B, legs: [legM(-1, dz), legM(1, dz)], arms };
}

let G = null;    // the block a frame is carved in, made the first time

/** One pose of a person as voxels: { w, d, h, ox, oy, vox } cropped to what it fills; ox, oy: where its center is, in voxels. */
function buildFrame(o, P) {
  G ??= new Uint8Array(GW * GD * GH);
  const g = G;
  g.fill(0);
  const rg = rig(o, P), { dz, B, D } = rg, bodyF = sc(B, BD.body);
  let footY = 0;
  for (const s of [-1, 1]) {
    const [hip, knee, ankle] = rg.legs[s > 0 ? 1 : 0];
    if (s < 0) footY = xf(ankle, 0, 0.9 * BD.foot[1], 0)[1] - CY;
    put(g, sc(hip, BD.leg), capsule([0, 0, 0.5], [0, 0, -THIGH], 2.5, 2.15, (t, x, y) => (Math.abs(y) < 0.3 && x * s > 1.3 ? DK(C.BREECHES) : C.BREECHES)));
    put(g, sc(knee, BD.leg), capsule([0, 0, 0.4], [0, -0.2, -SHIN + 2.2], 2.25, 1.95, C.BOOT));
    put(g, sc(knee, BD.leg), capsule([0, 0, 0.7], [0, 0, -1.0], 2.8, 2.7, (t, x, y, z) => (z < -0.9 || z > 1.0 ? DK(C.CUFF) : C.CUFF)));
    put(g, sc(ankle, BD.foot), [[-1.9, -2.2, 0], [1.9, 4.0, 2.6], (x, y, z) => {
      if (y > 2.4 && (x / 1.9) ** 2 + ((y - 2.4) / 1.6) ** 2 > 1) return 0;
      if (z > 2.6 - 0.5 * Math.max(0, y - 0.6)) return 0;
      if (y < -1.4 && (x / 1.9) ** 2 + ((y + 1.4) / 0.8) ** 2 > 1) return 0;
      return z < 0.5 || (y < -0.6 && z < 0.95) ? DK(C.BOOT) : C.BOOT;
    }]);
  }
  if (o.coat) {
    // the coat's skirts: flaring from the waist, open down the front, trailing as she moves
    put(g, bodyF, [[-10, -10, -10], [10, 10, 1.2], (x, y, z) => {
      const k = clamp(-z / 9.6, 0, 1), k2 = k * k;
      const yy = y - P.skirt * k2 + 0.7 * k, xx = x - P.skirtX * k2;
      const a = 5.6 + 2.0 * k, b = 3.8 + 1.9 * k;
      if (pw(xx / a, 2.6) + pw(yy / b, 2.6) > 1 || z < -9.6) return 0;
      const open = 1.9 + 1.7 * k, ax = Math.abs(xx);
      if (yy > 0.2 && ax < open) return 0;
      if (yy > 0.2 && ax < open + 1.2) return C.FACING;
      if (o.cuffTrim && yy > 0.2 && ax < open + 1.75) return C.TRIM;
      if (ax > a * 0.7 && Math.abs(yy) < 2.0 && z < -2.0 && z > -3.7) {
        if (z < -3.0 && z > -3.5 && frac(yy / 1.3 + 0.5) < 0.38) return C.TRIM;
        return Math.abs(yy) > 1.6 || z > -2.35 || z < -3.4 ? DK(C.COAT) : C.COAT;
      }
      if (yy < -b * 0.45 && k > 0.1 && (ax < 0.3 || Math.abs(ax - 1.9) < 0.3)) return DK(C.COAT);
      return k > 0.955 ? DK(C.COAT) : C.COAT;
    }]);
  }
  if (o.apron) {
    // the apron hangs on down the front of the legs to the knee
    put(g, bodyF, [[-4, 2, -9], [4, 6, 1], (x, y, z) => {
      const k = clamp(-z / 8.5, 0, 1);
      const front = 3.3 + 0.5 * k - P.skirt * 0.25 * k;
      if (Math.abs(x) > 3.4 + 0.5 * k || y < front - 0.7 || y > front || z < -8.5) return 0;
      return z < -8.0 || Math.abs(x) > 3.1 + 0.5 * k ? DK(C.APRON) : C.APRON;
    }]);
  }
  if (o.sashTail) put(g, bodyF, capsule([-4.0, 2.7, 0.8], [-4.8 + P.skirtX * 0.5, 3.4 + P.skirt * 0.4, -5.2], 1.1, 0.8, (t) => (t > 0.88 ? C.TRIM : t > 0.8 ? DK(C.SASH) : C.SASH)));
  if (o.hilt) put(g, bodyF, capsule([-5.9, 0.8, 0.4], [-7.3 - P.sword * 0.5, -7.0, -6.4 + P.sword * 0.4], 0.95, 0.75, (t) => (t > 0.86 || t < 0.12 ? C.TRIM : C.SCAB)));
  const hs = BD.hand, handS = [hs, hs, hs * Math.sqrt(BD.arm[2])];
  for (const { sh, el, hand } of rg.arms) {
    put(g, sc(sh, BD.arm), capsule([0, 0, 0.2], [0, 0, -ARM], 2.15, 1.9, o.coat ? C.COAT : C.SHIRT));
    if (o.coat) {
      put(g, sc(el, BD.arm), capsule([0, 0, 0], [0, 0, -4.4], 1.9, 1.85, C.COAT));
      put(g, sc(el, BD.arm), [[-2.8, -2.8, -4.5], [2.8, 2.8, -1.7], (x, y, z) => {      // the big cuff, turned back and flaring to the elbow
        if (Math.hypot(x, y) > 2.25 + 0.14 * (z + 4.5)) return 0;
        if (z > -2.25) return o.cuffTrim ? C.TRIM : DK(C.FACING);
        if (y < -0.9 && Math.abs(z + 3.3) < 0.3 && frac(x / 1.25 + 0.5) < 0.4) return C.TRIM;
        return z < -4.2 ? DK(C.FACING) : C.FACING;
      }]);
      put(g, sc(el, BD.arm), [[-2.2, -2.2, -5.0], [2.2, 2.2, -4.4], (x, y) => (Math.hypot(x, y) > 2.05 ? 0 : (Math.floor(Math.atan2(y, x) * 3) & 1) ? DK(C.SHIRT) : C.SHIRT)]);
    } else {
      // shirt sleeves rolled to the elbow, bare forearms
      put(g, sc(el, BD.arm), capsule([0, 0, 0.3], [0, 0, -1.3], 2.2, 2.15, (t, x, y, z) => (z < -0.9 ? DK(C.SHIRT) : C.SHIRT)));
      put(g, sc(el, BD.arm), capsule([0, 0, -1.0], [0, 0, -4.6], 1.6, 1.45, C.SKIN));
    }
    put(g, sc(hand, handS), ellipsoid([0, 0, -0.1], [1.75, 1.5, 2.1], (x, y, z) => (z < -0.35 && (((Math.floor(x * Q * hs) % 2) + 2) % 2) === 1 ? C.LID : C.SKIN)));
    put(g, sc(hand, handS), capsule([0, 1.1, 0.5], [0, 1.75, -1.1], 0.62, 0.55, C.SKIN));
  }
  // the body and the head, moved by whole voxels
  const by = Math.round(P.bodyY * Q) / Q, hy = Math.round((P.bodyY + P.headY) * Q) / Q, hz = Math.round((dz + P.headLift) * Q) / Q;
  paintTorso(g, o, by, dz);
  const head = TR(CX, CY + 0.4 + hy, D.hip + D.headZ + hz);
  paintHead(g, o, P.blink, head);
  // what hangs from the head: the hair down the back, and the plume
  const Hd = sc(head, uni(BD.head));
  if (o.hair === 'long' || o.hair === 'curly') put(g, Hd, [[-7, -9, -12], [7, 2, 3], (x, y, z) => {
    const k = clamp((1 - z) / 10, 0, 1), k2 = k * k, big = o.hair === 'curly' ? 0.9 : 0;
    const yy = y + 2.2 + k * 1.4 - P.tailY * k2, xx = x - P.tail * k2;
    const a = 5.1 + big - 1.3 * k2;
    if (z < -9.8 - big * 2 || (xx / a) ** 2 + (yy / (2.7 + big)) ** 2 > 1) return 0;
    return o.hair === 'curly' ? curl(xx, yy, z) : strand(xx, Math.min(yy, -0.5), 0);
  }]);
  else if (o.hair === 'queue') put(g, Hd, capsule([0, -4.0, -1.5], [P.tail, -5.4 + P.tailY * 0.6, -7.6], 1.4, 0.9, (t, x) => (t > 0.12 && t < 0.32 ? C.RIBBON : Math.abs(x - P.tail * t) < 0.3 ? DK(C.HAIR) : C.HAIR)));
  if (o.hat === 'tricorne' && o.plume) {
    const fx = 5.6 + P.feather * 0.4;
    const plume = (t, x, y, z) => ((Math.floor((y + z) * 1.2) & 1) ? DK(C.FEATHER) : C.FEATHER);
    put(g, Hd, capsule([3.6, -1.5, BR + 2.2], [fx, -5.5, BR + 5.4], 1.25, 1.15, plume));
    put(g, Hd, capsule([fx, -5.5, BR + 5.4], [4.6 + P.feather, -8.6, BR + 4.2 + P.featherZ], 1.15, 0.6, plume));
  }
  return crop(g, footY);
}

/** Cut a carved block down to what it fills. */
function crop(g, footY) {
  let x0 = GW, x1 = -1, y0 = GD, y1 = -1, h = 0;
  for (let z = 0; z < GH; z++) for (let y = 0; y < GD; y++) {
    const o = GW * (y + GD * z);
    for (let x = 0; x < GW; x++) if (g[o + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; h = z + 1; }
  }
  const w = x1 - x0 + 1, d = y1 - y0 + 1, vox = new Uint8Array(w * d * h);
  for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) {
    const src = x0 + GW * (y + y0 + GD * z), dst = w * (y + d * z);
    vox.set(g.subarray(src, src + w), dst);
  }
  // the figure's own center (where it turns) from the middle of the cropped block, in voxels
  return { w, d, h, vox, ox: CX * Q - (x0 + w / 2), oy: CY * Q - (y0 + d / 2), footY };
}

/** The frames of an animation: 'idle' or 'walk'. */
export function carve(outfit, anim, n = anim === 'walk' ? WALK_N : IDLE_N) {
  const frames = [];
  for (let f = 0; f < n; f++) frames.push(carveFrame(outfit, anim, f, n));
  return frames;
}
/** One frame of an animation of n frames: carving them one at a time keeps a busy moment from stalling. */
export function carveFrame(outfit, anim, f, n = anim === 'walk' ? WALK_N : IDLE_N) {
  return buildFrame(outfit, anim === 'walk' ? walkPose(f, n) : idlePose(f, n));
}

/** How fast a person walks, in units a second, so their feet don't slide on the ground. */
export function walkSpeed(frames) {
  const ys = frames.map((f) => f.footY);
  return 2 * (Math.max(...ys) - Math.min(...ys)) / WALK_T;
}

// ---------------------------------------------------------------------------
// Colors and slice strips
// ---------------------------------------------------------------------------
const hexRGB = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** A person's colors, by index: each base color and its darker twin. */
export function palette(outfit) {
  const out = new Array(64).fill(null);
  for (const [name, hex] of Object.entries({ ...GEAR, ...outfit.pal })) {
    const i = C[name];
    if (!i) continue;
    const c = hexRGB(hex);
    out[i] = c;
    out[i + DARK] = mix(c.map((v) => v * 0.74), [40, 34, 70], 0.08);
  }
  // anything left without a color of its own wears the shirt's
  for (let i = 1; i < 64; i++) if (!out[i]) out[i] = out[i >= DARK ? C.SHIRT + DARK : C.SHIRT];
  return out;
}

const W5 = [1, 2, 3, 2, 1];
/**
 * A frame as slice strips for the renderer: { img, nrm, meta } with ImageData-like { width, height, data } (made with
 * the given maker, ImageData in the browser). Soft normals from the shape of the solid around each voxel that shows.
 */
export function strips(frame, pal, res, make = (w, h) => new ImageData(w, h)) {
  const { w, d, h, vox } = frame;
  const cols = Math.min(h, Math.max(1, Math.floor(2048 / w))), rows = Math.ceil(h / cols);
  const img = make(w * cols, d * rows), nrm = make(w * cols, d * rows);
  const at = (x, y, z) => (x < 0 || y < 0 || x >= w || y >= d || z >= h ? 0 : z < 0 ? 1 : vox[x + w * (y + d * z)]);
  for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
    const c = vox[x + w * (y + d * z)];
    if (!c) continue;
    const open = !at(x - 1, y, z) || !at(x + 1, y, z) || !at(x, y - 1, z) || !at(x, y + 1, z) || !at(x, y, z + 1) || !at(x, y, z - 1);
    let nx = 0, ny = 0, nz = 1;
    if (open) {
      nz = 0;
      for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        if ((!dx && !dy && !dz) || !at(x + dx, y + dy, z + dz)) continue;
        const k = W5[dx + 2] * W5[dy + 2] * W5[dz + 2];
        nx -= dx * k; ny -= dy * k; nz -= dz * k;
      }
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-3) { nx = 0; ny = 0; nz = 1; } else { nx /= l; ny /= l; nz /= l; }
    }
    const px = (z % cols) * w + x, py = Math.floor(z / cols) * d + y, o = (py * w * cols + px) * 4, col = pal[c];
    img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    nrm.data[o] = (nx * 0.5 + 0.5) * 255; nrm.data[o + 1] = (ny * 0.5 + 0.5) * 255; nrm.data[o + 2] = (nz * 0.5 + 0.5) * 255; nrm.data[o + 3] = 255;
  }
  return { img, nrm, meta: { file: 'figure', w, h: d, count: h, cols, res } };
}
