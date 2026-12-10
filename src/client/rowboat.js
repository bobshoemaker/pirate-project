/**
 * The landing party's boats as voxel stacks, like the ships: a planked open
 * boat with two thwarts, up to four men at the oars in their own shirts and
 * scarves, the oars at one of four points of their stroke (or shipped along
 * the thwarts while she lies on the beach), and the plunder stowed aft.
 *
 * The voxels are laid out the way tools/build_assets.py lays out a ship's, and
 * shaded from normals worked out the same way, so a boat sits among the ships
 * as one of them. They are built here rather than baked into assets/ because
 * every boat's crew is different and changes as men fall or come back with
 * chests; a boat is a few thousand voxels, so building one takes no time.
 */

export const RES = 2;                 // voxels per art px, as the ships
export const FRAMES = 4;              // points of the oars' stroke
const W = 25, L = 30, H = 12;         // across (oars and all), along (nose at +y), up
const CX = 12, YC = 14.5, HALF = 13.5;

const HULL = [0x6e, 0x4a, 0x2c], HULL_B = [0x7a, 0x54, 0x32], KEEL = [0x4a, 0x31, 0x1e];
const CAP = [0xa0, 0x72, 0x46], FLOOR = [0x8a, 0x64, 0x40], THWART = [0xa8, 0x7c, 0x4e];
const OAR = [0xd2, 0xab, 0x74], BLADE = [0xb4, 0x8c, 0x5a], LEGS = [0x3a, 0x2c, 0x22];
const CHEST = [0x7a, 0x4a, 0x22], BAND = [0xd8, 0xb0, 0x48];

const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const shade = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));

/** Half her beam at y (voxels from the stern), at height z: a bluff bow and a broad transom. */
function halfBeam(y, z) {
  const t = (y + 0.5 - YC) / HALF;
  if (t < -1 || t > 1) return 0;
  const top = t > 0 ? 4.6 * (1 - t ** 2.2) ** 0.6 : 4.6 * (0.62 + 0.38 * (1 - Math.abs(t) ** 2.4));
  // she narrows to the keel, and her stem and transom rake in below
  if (z === 0 && (t > 0.84 || t < -0.92)) return 0;
  return top * (0.5 + 0.5 * Math.min(1, z / 4));
}

// seats: [the man's first column of three, y of the thwart]; port then starboard, fore thwart then aft
const THWARTS = [19, 9];
const SEATS = [[CX + 1, THWARTS[0]], [CX - 3, THWARTS[0]], [CX + 1, THWARTS[1]], [CX - 3, THWARTS[1]]];

/**
 * Build one: men[i] is the man on seat i ({ shirt, skin, scarf } as CSS colours)
 * or nothing; frame is the point of the stroke, 0..FRAMES-1, or -1 with the oars
 * shipped; chests how many chests are stowed aft. Returns the slices and their
 * normals, each a canvas laid out as the renderer wants, and its meta.
 */
export function buildRowboat(men, frame, chests = 0) {
  const a = new Uint8ClampedArray(W * L * H * 4);
  const set = (x, y, z, c) => {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (x < 0 || y < 0 || z < 0 || x >= W || y >= L || z >= H) return;
    const i = ((z * L + y) * W + x) * 4;
    a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; a[i + 3] = 255;
  };

  // ---- the hull: keel, three strakes, the gunwale's cap; floorboards inside
  for (let y = 0; y < L; y++) {
    for (let z = 0; z <= 4; z++) {
      const hw = halfBeam(y, z);
      if (!hw) continue;
      const end = halfBeam(y - 1, z) === 0 || halfBeam(y + 1, z) === 0;     // her stem and transom
      for (let x = Math.floor(CX + 0.5 - hw); x < Math.ceil(CX + 0.5 + hw); x++) {
        const d = Math.abs(x + 0.5 - (CX + 0.5)) / hw;
        const edge = d > 1 - 1.2 / hw || end;
        if (z === 0) set(x, y, z, d > 0.6 ? HULL : KEEL);
        else if (z === 4) { if (edge) set(x, y, z, shade(CAP, (x + y) % 4 ? 1 : 0.92)); }
        else if (edge) set(x, y, z, shade(z === 2 ? HULL_B : HULL, z === 3 ? 1.06 : 1));
        else if (z === 1) set(x, y, z, shade(FLOOR, (x + y * 3) % 4 ? 1 : 0.88));
      }
    }
  }
  // the thwarts, and the stern sheets the cox would sit on
  for (const ty of [...THWARTS, 4]) {
    for (let y = ty; y < ty + (ty === 4 ? 3 : 2); y++) {
      const hw = halfBeam(y, 3);
      for (let x = Math.floor(CX + 0.5 - hw); x < Math.ceil(CX + 0.5 + hw); x++) set(x, y, 3, shade(THWART, y === ty ? 0.94 : 1));
    }
  }

  // ---- the plunder, stowed in the stern sheets
  for (let i = 0; i < Math.min(2, chests); i++) {
    const x0 = i ? CX + 1 : CX - 3, y0 = 4;
    for (let x = x0; x < x0 + 3; x++) for (let y = y0; y < y0 + 2; y++) for (let z = 4; z <= 5; z++) {
      set(x, y, z, x === x0 + 1 ? BAND : shade(CHEST, z === 5 ? 1.12 : 1));
    }
  }

  // ---- the men, and their oars
  SEATS.forEach(([sx, ty], i) => {
    const m = men[i];
    const out = sx > CX ? 1 : -1;                         // the side his oar goes out on
    const lockX = CX + 0.5 + out * (halfBeam(ty - 1, 4) + 0.2) - 0.5, lockY = ty - 1;
    if (!m) return;
    const shirt = hex(m.shirt), skin = hex(m.skin), scarf = hex(m.scarf);
    // seated on the thwart, facing aft: thighs forward of him along it, his back to the bow
    for (const x of [sx, sx + 1, sx + 2]) {
      const mid = x === sx + 1;
      if (!mid) { set(x, ty - 1, 3, LEGS); set(x, ty - 2, 3, LEGS); set(x, ty - 3, 2, LEGS); }
      for (let z = 4; z <= 7; z++) for (const y of [ty, ty + 1]) set(x, y, z, shade(shirt, z === 7 ? 1.08 : z === 4 ? 0.88 : 1));
      for (let z = 8; z <= 9; z++) for (const y of [ty, ty + 1]) set(x, y, z, shade(skin, z === 9 ? 1.05 : 1));
      for (const y of [ty, ty + 1]) set(x, y, 10, scarf);
    }
    set(sx + 1, ty + 2, 9, shade(scarf, 0.85));                  // the scarf's tail behind him

    if (frame < 0) return;
    // the stroke: the blade swings from forward (the catch) to aft through the water, and back clear of it
    const p = ((frame + 0.5) / FRAMES) * Math.PI * 2;   // two frames pulling through the water, two coming back over it
    const sweep = Math.cos(p), lift = Math.sin(p) > 0 ? 0 : 2.6 * -Math.sin(p) + 0.4;
    const bx = lockX + out * 9.2, by = lockY + sweep * 4, bz = lift;
    const R = [lockX, lockY, 4], B = [bx, by, bz];
    const hand = [R[0] - (B[0] - R[0]) * 0.33, R[1] - (B[1] - R[1]) * 0.33, Math.min(7, 4 + (4 - bz) * 0.33)];
    // his arms out to the loom
    const sh = [out > 0 ? sx + 2 : sx, ty - 0.5, 6];
    line(set, sh, hand, shirt);
    // the loom and shaft, two voxels thick so they read as a pixel at the least
    line(set, hand, B, OAR, 1);
    // the blade: its last few voxels, broader fore and aft
    for (let k = 0; k <= 3; k++) {
      const f = 1 - k * 0.09;
      const q = [R[0] + (B[0] - R[0]) * f, R[1] + (B[1] - R[1]) * f, R[2] + (B[2] - R[2]) * f];
      for (let dy = -1; dy <= 1; dy++) set(q[0], q[1] + dy, q[2], shade(BLADE, dy ? 0.92 : 1));
    }
    set(hand[0], hand[1], hand[2], skin); set(hand[0], hand[1] + 1, hand[2], skin);
  });

  // with nobody at them the oars lie fore and aft along the thwarts
  if (frame < 0) {
    for (const x of [CX - 1, CX + 1]) for (let y = 3; y < 27; y++) set(x, y, 4, y > 22 ? BLADE : OAR);
  }

  return pack(a);
}

/** Voxels along p0..p1, ends included; thick: one more alongside, towards +y. */
function line(set, p0, p1, c, thick = 0) {
  const n = Math.ceil(Math.max(Math.abs(p1[0] - p0[0]), Math.abs(p1[1] - p0[1]), Math.abs(p1[2] - p0[2])) * 2) + 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = p0[0] + (p1[0] - p0[0]) * t, y = p0[1] + (p1[1] - p0[1]) * t, z = p0[2] + (p1[2] - p0[2]) * t;
    set(x, y, z, c);
    if (thick) set(x, y + 1, z, c);
  }
}

/**
 * Lay the slices out ground slice first, `cols` to a row, with their normals:
 * the occupancy blurred and its gradient taken, as tools/build_assets.py does.
 */
function pack(a) {
  const P = 4, PW = W + 2 * P, PL = L + 2 * P, PH = H + 2 * P;
  let o = new Float32Array(PW * PL * PH);
  const at = (x, y, z) => (z * PL + y) * PW + x;
  for (let z = 0; z < H; z++) for (let y = 0; y < L; y++) for (let x = 0; x < W; x++) {
    if (a[((z * L + y) * W + x) * 4 + 3]) o[at(x + P, y + P, z + P)] = 1;
  }
  // whatever stands on the ground continues into it
  for (let z = 0; z < P; z++) for (let i = 0; i < PW * PL; i++) o[z * PW * PL + i] = o[P * PW * PL + i];
  const K = [1, 2, 3, 2, 1];
  const strides = [1, PW, PW * PL], sizes = [PW, PL, PH];
  for (let axis = 0; axis < 3; axis++) {
    const n = new Float32Array(o.length), st = strides[axis], size = sizes[axis];
    for (let z = 0; z < PH; z++) for (let y = 0; y < PL; y++) for (let x = 0; x < PW; x++) {
      const i = at(x, y, z), c = [x, y, z][axis];
      let s = 0;
      for (let k = -2; k <= 2; k++) if (c + k >= 0 && c + k < size) s += o[i + k * st] * K[k + 2];
      n[i] = s / 9;
    }
    o = n;
  }
  const g = (i, axis, c) => {
    const st = strides[axis], size = sizes[axis];
    if (c === 0) return o[i + st] - o[i];
    if (c === size - 1) return o[i] - o[i - st];
    return (o[i + st] - o[i - st]) / 2;
  };

  const cols = H, cw = W * cols, ch = L;
  const img = new ImageData(cw, ch), nrm = new ImageData(cw, ch);
  for (let z = 0; z < H; z++) for (let y = 0; y < L; y++) for (let x = 0; x < W; x++) {
    const s = ((z * L + y) * W + x) * 4, d = (y * cw + z * W + x) * 4;
    if (!a[s + 3]) { nrm.data.set([128, 128, 255, 255], d); continue; }
    img.data.set(a.subarray(s, s + 4), d);
    const i = at(x + P, y + P, z + P);
    let nx = -g(i, 0, x + P), ny = -g(i, 1, y + P), nz = -g(i, 2, z + P);
    const ln = Math.hypot(nx, ny, nz);
    if (ln > 1e-4) { nx /= ln; ny /= ln; nz /= ln; } else { nx = 0; ny = 0; nz = 1; }
    nrm.data.set([Math.round((nx * 0.5 + 0.5) * 255), Math.round((ny * 0.5 + 0.5) * 255), Math.round((nz * 0.5 + 0.5) * 255), 255], d);
  }
  const canvas = (data) => {
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    c.getContext('2d').putImageData(data, 0, 0);
    return c;
  };
  return { image: canvas(img), normals: canvas(nrm), meta: { file: 'rowboat', w: W, h: L, count: H, cols, res: RES } };
}
