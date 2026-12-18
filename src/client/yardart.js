/**
 * What stands in the shipyard (src/client/yard.js), sculpted in voxels at the ships' own density (two to the art px)
 * and handed over as sprite stacks like the ones in assets/ (voxstack.js packStack): the berth a ship is hauled out
 * on, fitted to her own hull, the sheer legs over her bow, the shipwright's shed and sawpit, the traders' houses, the
 * storehouse, the jetty and its boat, and the lumber, casks and gear lying about.
 *
 * A piece is drawn nose toward its heading: +y is its front, +x its right hand seen from above with the front down.
 * Nothing here touches the DOM (packing a piece into a texture is the caller's business), so it can be tested in Node.
 */

export const RES = 2;                 // voxels to the art px, as the ships are

/** A block of voxels: RGBA bytes, x fastest, then y, then z (as packStack wants them). */
export class Vox {
  constructor(W, L, H) {
    this.W = W; this.L = L; this.H = H;
    this.a = new Uint8Array(W * L * H * 4);
  }
  has(x, y, z) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    return x >= 0 && y >= 0 && z >= 0 && x < this.W && y < this.L && z < this.H && this.a[((z * this.L + y) * this.W + x) * 4 + 3] > 0;
  }
  set(x, y, z, c) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (x < 0 || y < 0 || z < 0 || x >= this.W || y >= this.L || z >= this.H) return;
    const i = ((z * this.L + y) * this.W + x) * 4;
    this.a[i] = c[0]; this.a[i + 1] = c[1]; this.a[i + 2] = c[2]; this.a[i + 3] = 255;
  }
  clear(x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= this.W || y >= this.L || z >= this.H) return;
    this.a[((z * this.L + y) * this.W + x) * 4 + 3] = 0;
  }
  /** A box, corners included. c: a color, or (x, y, z) => color. */
  box(x0, y0, z0, x1, y1, z1, c) {
    const f = typeof c === 'function' ? c : null;
    for (let z = Math.round(z0); z <= Math.round(z1); z++) for (let y = Math.round(y0); y <= Math.round(y1); y++) for (let x = Math.round(x0); x <= Math.round(x1); x++) this.set(x, y, z, f ? f(x, y, z) : c);
  }
  /** A straight run of voxels from one point to another, `thick` across. */
  line(p, q, c, thick = 1) {
    const n = Math.ceil(Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), Math.abs(q[2] - p[2]))) || 1;
    const h = (thick - 1) / 2;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, z = p[2] + (q[2] - p[2]) * t;
      for (let dx = -Math.floor(h); dx <= Math.ceil(h); dx++) for (let dy = -Math.floor(h); dy <= Math.ceil(h); dy++) this.set(x + dx, y + dy, z, c);
    }
  }
  /** An upright cylinder (a cask, a pile, a kettle). */
  drum(cx, cy, z0, z1, r, c) {
    const f = typeof c === 'function' ? c : null;
    for (let z = z0; z <= z1; z++) for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      if (Math.hypot(x - cx, y - cy) <= r) this.set(x, y, z, f ? f(x, y, z) : c);
    }
  }
}

// ---------------------------------------------------------------------------
// Colors: the ships' own timber, rope and iron, and what a tropical yard is built of
// ---------------------------------------------------------------------------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const P = Object.fromEntries(Object.entries({
  plank: '#c9a46a', plankB: '#b8935c', plankC: '#d6b47c', beam: '#80583a', beamB: '#6c4a30', dark: '#4a3424', post: '#5e4430',
  rope: '#b79a6a', iron: '#2a2c33', ironB: '#3c3f47', tar: '#23201f', pitch: '#3a2f2a',
  tallow: '#d9d2b4', tallowB: '#c6bf9f', weed: '#8e9a7a', keel: '#6a4c34',
  wall: '#e9e0c8', wallB: '#d8cdb0', stone: '#8d939d', stoneB: '#747a85', stoneC: '#a7adb6', brick: '#a6583f', brickB: '#8f4a36',
  tile: '#b5553a', tileB: '#9c4730', tileC: '#c96a48', thatch: '#b99a55', thatchB: '#a28647', thatchC: '#cbb06a',
  slate: '#56606e', slateB: '#48515e', shingle: '#7a5a3e', shingleB: '#6a4c34',
  door: '#4f3626', glass: '#27333d', lit: '#f6cf62',
  red: '#b23a2e', white: '#efe9d8', green: '#3f7a4f', blue: '#2f5f8f', gold: '#d9a93a',
  canvas: '#e4dcc6', canvasB: '#cfc6ad', sack: '#c2a878', fire: '#f09a3a', ember: '#d0552a', sand: '#d9c182',
}).map(([k, v]) => [k, hex(v)]));
export const PAL = P;

/** A hash of a place, for the grain of planks and the like: 0 to 1. */
function hash(x, y, z = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const pick = (list, k) => list[Math.min(list.length - 1, Math.floor(k * list.length))];
/** Planking laid along y: boards two voxels wide, each its own shade. */
const planksY = (cols) => (x, y) => pick(cols, hash(x >> 1, y >> 4, 7));
const planksX = (cols) => (x, y) => pick(cols, hash(x >> 4, y >> 1, 11));
const WOOD = [P.plank, P.plankB, P.plankC, P.plank];
const TIMBER = [P.beam, P.beamB, P.beam, P.post];

// ---------------------------------------------------------------------------
// The berth: slip, keel blocks, the ship's own bottom, shores and staging
// ---------------------------------------------------------------------------
export const KEEL_BLOCKS = 3;                     // voxels of blocks under her keel
/** How deep a hull this wide at the waterline (voxels, counted across her widest row) is drawn below it, in voxels. */
export const draftOf = (wide) => Math.max(9, Math.min(18, Math.round(wide * 0.4)));
/** How high the berth holds her waterline above the ground, in art px. */
export const berthLift = (wide) => (KEEL_BLOCKS + draftOf(wide)) / RES;

/**
 * The berth for one hull. mask: her waterline as she is drawn (the lowest slice of her stack), w by l voxels, 1 where
 * she is; nose at +y. Returns { vox, w, l, pad, lift }: a block w + 2 pad by l + 2 pad voxels with her own middle at
 * its middle, so it is drawn where she is and turned as she is.
 *
 * Under her: the ways running down to the water astern, the blocks her keel sits on, and her bottom below the
 * waterline, which her own stack leaves out (it is drawn afloat): tallowed pale, rounding in to the keel. Round her:
 * shores set against her sides, and a staging of planks on posts along both of them, with a ladder up to it.
 */
export function berth(mask, w, l, ways = 46) {
  // each row's span of hull
  const rows = [];
  let y0 = l, y1 = -1, wide = 0;
  for (let y = 0; y < l; y++) {
    let a = w, b = -1;
    for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x < a) a = x; b = x; }
    rows.push(b >= a ? [a, b] : null);
    if (b >= a) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); wide = Math.max(wide, b - a + 1); }
  }
  if (y1 < 0) return null;
  const D = draftOf(wide), K = KEEL_BLOCKS, top = K + D;
  const pad = Math.max(ways, 12), W = w + 2 * pad, L = l + 2 * pad, H = top + 10;
  const V = new Vox(W, L, H);
  const cx = pad + (w - 1) / 2;
  const hull = (x, y) => { const r = rows[y - pad]; return !!r && x - pad >= r[0] && x - pad <= r[1]; };

  // the ways: two rails on sleepers, from under her bow down past her stern into the water
  const rail = Math.max(3, Math.round(wide * 0.22));
  const wy0 = pad + y0 - ways + 2, wy1 = pad + y1 - 2;
  for (let y = wy0; y <= wy1; y++) {
    for (const s of [-1, 1]) for (let k = 0; k < 2; k++) { V.set(cx + s * rail + k * s, y, 0, pick(TIMBER, hash(y >> 3, s, 3))); V.set(cx + s * rail + k * s, y, 1, pick(TIMBER, hash(y >> 3, s, 3))); }
    if ((y - wy0) % 7 === 0) for (let x = Math.round(cx - rail - 3); x <= Math.round(cx + rail + 3); x++) V.set(x, y, 0, P.beamB);   // a sleeper
  }
  // keel blocks and the cradle's cross timbers under her
  for (let y = pad + y0 + 3; y <= pad + y1 - 3; y++) {
    const r = rows[y - pad], half = (r[1] - r[0] + 1) / 2;
    if ((y - pad - y0) % 9 < 3) V.box(cx - 1, y, 0, cx + 1, y, K - 1, P.dark);
    if ((y - pad - y0) % 18 === 4) for (let x = Math.round(cx - half * 0.8); x <= Math.round(cx + half * 0.8); x++) V.box(x, y, 1, x, y + 1, K - 1, pick(TIMBER, hash(x >> 2, y, 5)));
  }
  // her bottom: each level a share of her waterline's breadth, fuller toward the waterline; the ends cut away to a rake
  for (let k = 0; k < D; k++) {
    const u = (k + 1) / D, share = Math.pow(u, 0.42), cut = Math.round((D - 1 - k) * 0.9);
    for (let y = y0 + cut; y <= y1 - Math.round(cut * 0.35); y++) {
      const r = rows[y];
      if (!r) continue;
      const mid = (r[0] + r[1]) / 2, half = (r[1] - r[0] + 1) / 2 * share;
      for (let x = Math.ceil(mid - half); x <= Math.floor(mid + half); x++) {
        // tallow and brimstone, grown a little green along the turn of the bilge, and dark at the waterline where the tar shows through
        const edge = Math.abs(x - mid) > half - 1.2, g = hash(x >> 1, y >> 2, k);
        V.set(pad + x, pad + y, K + k, k === D - 1 && g > 0.6 ? P.pitch : edge && g > 0.72 ? P.weed : g > 0.55 ? P.tallowB : P.tallow);
      }
    }
    // the keel itself, the length of her
    for (let y = y0 + Math.round(cut * 0.4); y <= y1 - 1; y++) if (rows[y]) { const mid = Math.round((rows[y][0] + rows[y][1]) / 2); if (k < 2) V.set(pad + mid, pad + y, K + k, P.keel); }
  }
  // shores: props from the ground up to her side, every so often along her
  for (let y = y0 + 8; y <= y1 - 6; y += 11) {
    const r = rows[y];
    if (!r || r[1] - r[0] < wide * 0.45) continue;
    for (const s of [-1, 1]) {
      const at = pad + (s < 0 ? r[0] : r[1]);
      V.line([at + s * (D + 3), pad + y, 0], [at + s, pad + y, top - 1], P.beam);
    }
  }
  // the staging: a walk of planks on posts along one side at her waterline with a ladder up to it from astern (the
  // other is left clear, her bottom bare to the scrapers), and a ladder to her rail on the clear side
  const sy0 = y0 + Math.round((y1 - y0) * 0.16), sy1 = y1 - Math.round((y1 - y0) * 0.18);
  {
    const ym = Math.round((y0 + y1) / 2) - 4, r = rows[ym];
    if (r) for (let z = 0; z <= top + 5; z++) {
      const x = pad + r[1] + 1 + Math.round((top + 5 - z) * 0.4);
      V.set(x, pad + ym, z, P.post); V.set(x, pad + ym + 3, z, P.post);
      if (z % 3 === 1) for (let k = 1; k < 3; k++) V.set(x, pad + ym + k, z, P.plankB);
    }
  }
  for (const s of [-1]) {
    for (let y = sy0; y <= sy1; y++) {
      const r = rows[y];
      if (!r) continue;
      const side = pad + (s < 0 ? r[0] : r[1]), o0 = side + s * 3, o1 = side + s * 6;
      for (let x = Math.min(o0, o1); x <= Math.max(o0, o1); x++) V.set(x, pad + y, top + 1, pick(WOOD, hash(x, y >> 3, 9)));
      if ((y - sy0) % 10 === 0 || y === sy1) {
        V.box(o1, pad + y, 0, o1, pad + y, top + 4, P.post);                                  // a post, standing a little proud of the walk
        V.line([o1, pad + y, 0], [o1 + s * 4, pad + y + 3, 0], P.post);                       // and its foot
      }
      if ((y - sy0) % 10 === 5) V.set(o1, pad + y, top + 3, P.rope);                          // a hand line between the posts
    }
    const r = rows[sy0];
    if (r) {
      const side = pad + (s < 0 ? r[0] : r[1]) + s * 5;
      for (let z = 0; z <= top + 1; z++) { V.set(side, pad + sy0 - 1 - (top + 1 - z) * 0.55, z, P.post); if (z % 2 === 0) V.set(side - s, pad + sy0 - 1 - (top + 1 - z) * 0.55, z, P.plankB); }
    }
  }
  return { vox: V, w: W, l: L, h: H, pad, lift: top / RES, wide, draft: D, rows, y0, y1 };
}

// ---------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------
/**
 * A house: walls w by l voxels on a footing, wh high, under a pitched roof whose ridge runs along x (o.ridge 'x') or y.
 * o: { wall, wallB, roof: [colors], ridge, eave, door: 'front' | 'side', lit, chimney, floor2 }.
 * Its front is +y. Drawn into V with its corner at (x0, y0, z0).
 */
function house(V, x0, y0, z0, w, l, wh, o = {}) {
  const wall = o.wall || P.wall, wallB = o.wallB || P.wallB, roof = o.roof || [P.tile, P.tileB, P.tileC, P.tile];
  const x1 = x0 + w - 1, y1 = y0 + l - 1, eave = o.eave ?? 1;
  const timber = o.timber;      // half-timbered: posts at the corners and a rail round the first floor
  V.box(x0, y0, z0, x1, y1, z0 + wh - 1, (x, y, z) => {
    const face = x === x0 || x === x1 || y === y0 || y === y1;
    if (!face) return wallB;
    if (timber && ((x === x0 || x === x1) && (y === y0 || y === y1) || z === z0 + Math.floor(wh / 2) || z === z0 + wh - 1)) return timber;
    if (z === z0) return o.foot || P.stoneB;
    return hash(x, y, z) > 0.86 ? wallB : wall;
  });
  // windows and a door
  const win = (x, y, z, lit) => V.set(x, y, z, lit ? P.lit : P.glass);
  const levels = wh >= 13 ? [z0 + 4, z0 + 10] : [z0 + Math.max(3, Math.floor(wh / 2))];
  levels.forEach((z, li) => {
    for (let x = x0 + 3; x <= x1 - 3; x += 5) { win(x, y1, z, o.lit && li === 0 && hash(x, 1) > 0.4); win(x, y1, z + 1, o.lit && li === 0 && hash(x, 1) > 0.4); win(x, y0, z, false); win(x, y0, z + 1, false); }
    for (let y = y0 + 3; y <= y1 - 3; y += 5) { win(x0, y, z, false); win(x0, y, z + 1, false); win(x1, y, z, o.lit && hash(y, 2) > 0.5); win(x1, y, z + 1, o.lit && hash(y, 2) > 0.5); }
  });
  const dx = Math.round((x0 + x1) / 2);
  if (o.door !== 'none') V.box(dx - 1, y1, z0 + 1, dx, y1, z0 + 4, P.door);
  // the roof
  const alongX = (o.ridge || 'x') === 'x';
  const span = alongX ? l : w, half = span / 2, pitch = o.pitch ?? 0.9, rz = z0 + wh;
  for (let s = -eave; s < span + eave; s++) {
    const d = Math.min(s + 0.5, span - s - 0.5), h = Math.max(0, Math.round(d * pitch));
    const run = alongX ? [x0 - eave, x1 + eave] : [y0 - eave, y1 + eave];
    for (let t = run[0]; t <= run[1]; t++) {
      const x = alongX ? t : x0 + s, y = alongX ? y0 + s : t;
      const c = pick(roof, hash(alongX ? t >> 1 : s, alongX ? s : t >> 1, 13));
      V.set(x, y, rz + h, c);
      if (d < half - 0.5) V.set(x, y, rz + h - 1, c);
      // the gable walls under it
      const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
      if (inside && (alongX ? (t === x0 || t === x1) : (t === y0 || t === y1))) for (let z = rz; z < rz + h; z++) V.set(x, y, z, timber && z === rz ? timber : wall);
    }
  }
  if (o.chimney) {
    const cxm = x0 + (o.chimney[0] ?? 3), cym = y0 + (o.chimney[1] ?? 3), ch = rz + Math.round(half * pitch) + 2;
    V.box(cxm, cym, z0 + wh - 2, cxm + 1, cym + 1, ch, (x, y, z) => (hash(x, y, z) > 0.5 ? P.brick : P.brickB));
    V.box(cxm, cym, ch + 1, cxm + 1, cym + 1, ch + 1, P.tar);
  }
  return { rz, top: rz + Math.round(half * pitch) };
}

function cask(V, x, y, z0, h = 5, r = 1.6) {
  V.drum(x, y, z0, z0 + h - 1, r, (px, py, z) => (z === z0 + 1 || z === z0 + h - 2 ? P.iron : pick([P.beam, P.plankB, P.beamB], hash(px, py, 3))));
  V.drum(x, y, z0 + h, z0 + h, r - 0.5, P.plankB);
}
function crate(V, x, y, z0, s = 4, h = s) {
  V.box(x, y, z0, x + s - 1, y + s - 1, z0 + h - 1, (px, py, pz) => ((px === x || px === x + s - 1) && (py === y || py === y + s - 1) || pz === z0 + h - 1 && (px === x || py === y) ? P.beamB : pick([P.plank, P.plankB], hash(px, py, pz))));
}
function sacks(V, x, y, z0) {
  for (const [dx, dy, dz] of [[0, 0, 0], [3, 0, 0], [1, 2, 0], [1, 0, 2]]) V.box(x + dx, y + dy, z0 + dz, x + dx + 2, y + dy + 1, z0 + dz + 1, (px, py, pz) => (hash(px, py, pz) > 0.7 ? P.canvasB : P.sack));
}
/** A stack of sawn planks or squared logs, laid along y. */
function lumber(V, x0, y0, z0, w, l, h, cols = WOOD) {
  for (let z = 0; z < h; z++) for (let x = 0; x < w - (z >> 1); x++) {
    const jut = Math.round((hash(x, z, 5) - 0.5) * 3);
    V.box(x0 + x + (z >> 2), y0 + jut, z0 + z, x0 + x + (z >> 2), y0 + l - 1 + jut, z0 + z, pick(cols, hash(x >> 1, z, 9)));
  }
}
function sign(V, x, y, z0, c, tall = 9) {
  V.box(x, y, z0, x, y, z0 + tall, P.post);
  V.box(x, y + 1, z0 + tall, x, y + 3, z0 + tall, P.post);
  V.box(x, y + 1, z0 + tall - 3, x, y + 3, z0 + tall - 1, c);
}
function flagpole(V, x, y, z0, tall, c) {
  V.box(x, y, z0, x, y, z0 + tall, P.post);
  V.set(x, y, z0 + tall + 1, P.gold);
  for (let k = 0; k < 6; k++) for (let z = 0; z < 4 - (k > 3 ? 1 : 0); z++) V.set(x + 1 + k, y, z0 + tall - z - (k >> 2), c);
}
function awning(V, x0, x1, y, z, depth, cols) {
  for (let d = 0; d < depth; d++) for (let x = x0; x <= x1; x++) V.set(x, y + d, z - Math.floor(d / 2), cols[(x >> 1) % cols.length]);
  for (const x of [x0, x1]) V.box(x, y + depth - 1, 0, x, y + depth - 1, z - Math.floor((depth - 1) / 2) - 1, P.post);
}

/** Every loose piece of the yard: name -> a function returning { vox, pick: art px round its middle to click it within }. */
export const PIECES = {
  /** Mara Vane's shed: a long open-sided roof on posts, a bench and a hull's frames set up under it, a tool store at its back. */
  shed() {
    const V = new Vox(64, 50, 30);
    const x0 = 6, x1 = 57, y0 = 6, y1 = 40;
    for (const x of [x0, x0 + 17, x0 + 34, x1]) for (const y of [y0 + 12, y1]) V.box(x, y, 0, x + 1, y + 1, 12, P.post);
    // the closed store at the back, under the same roof
    house(V, x0, y0, 0, x1 - x0 + 1, 12, 12, { wall: P.plank, wallB: P.plankB, foot: P.beamB, timber: P.beam, roof: [P.plank], door: 'none', pitch: 0 });
    V.box(x0 + 8, y0 + 11, 1, x0 + 11, y0 + 11, 6, P.door);
    // one roof over both, its ridge along x
    const span = y1 - y0 + 4;
    for (let s = 0; s < span; s++) {
      const d = Math.min(s + 0.5, span - s - 0.5), h = Math.round(d * 0.42);
      for (let x = x0 - 2; x <= x1 + 2; x++) {
        const c = pick([P.shingle, P.shingleB, P.shingle, P.beamB], hash(x >> 1, s >> 1, 3));
        V.set(x, y0 - 2 + s, 13 + h, c); V.set(x, y0 - 2 + s, 12 + h, c);
      }
    }
    // under it: a bench, and a boat's frames on a strongback
    V.box(x0 + 22, y0 + 15, 0, x0 + 31, y0 + 17, 3, planksX(WOOD));
    V.box(x0 + 36, y0 + 26, 0, x0 + 47, y0 + 26, 1, P.beam);
    for (let k = 0; k < 6; k++) { const x = x0 + 37 + k * 2; for (let z = 1; z < 6; z++) { V.set(x, y0 + 26 - Math.round(Math.sqrt(z) * 1.6), z, P.plankC); V.set(x, y0 + 26 + Math.round(Math.sqrt(z) * 1.6), z, P.plankC); } }
    // outside: lumber stacked to dry, and a grindstone
    lumber(V, x0 - 4, y1 + 3, 0, 7, 9, 4);
    V.drum(x1 + 3, y1 + 4, 1, 4, 1.8, P.stone);
    V.box(x1 + 2, y1 + 4, 0, x1 + 4, y1 + 4, 0, P.beam);
    return { vox: V, pick: 18 };
  },

  /** The sawpit: a great log on trestles over a pit, half of it already planks, and the stacks seasoning beside it. */
  sawpit() {
    const V = new Vox(44, 40, 12);
    for (const y of [8, 30]) { V.box(10, y, 0, 10, y, 5, P.post); V.box(20, y, 0, 20, y, 5, P.post); V.box(9, y, 5, 21, y, 5, P.beam); }
    for (let y = 4; y <= 34; y++) for (let x = 13; x <= 17; x++) for (let z = 6; z <= 9; z++) {
      if (Math.hypot(x - 15, z - 7.5) > 2.6) continue;
      V.set(x, y, z, y > 20 ? pick(WOOD, hash(x, y >> 2, z)) : z === 9 || x === 13 || x === 17 ? P.dark : P.beam);
    }
    V.box(15, 14, 4, 15, 14, 11, P.ironB);                           // the pit saw, standing in its cut
    lumber(V, 26, 6, 0, 8, 22, 5);
    lumber(V, 27, 30, 0, 6, 8, 3, TIMBER);
    for (let k = 0; k < 14; k++) V.set(11 + Math.round(hash(k, 1) * 9), 12 + Math.round(hash(k, 2) * 12), 0, P.plankC);   // sawdust
    return { vox: V, pick: 0 };
  },

  /** The sheer legs: two spars lashed at the head and guyed, leaning out over her bow, with a tackle and its fall. */
  sheers() {
    const V = new Vox(30, 40, 58);
    const head = [15, 12, 54];
    V.line([4, 30, 0], head, P.beam, 2);
    V.line([26, 30, 0], head, P.beam, 2);
    V.line([15, 38, 0], [15, 14, 53], P.rope);                       // the back guy
    V.line([15, 12, 53], [15, 12, 30], P.rope);                      // the fall
    V.box(14, 11, 28, 16, 13, 30, P.iron);                           // its block
    V.line([15, 12, 28], [15, 12, 24], P.iron);
    V.box(3, 29, 0, 5, 31, 1, P.dark); V.box(25, 29, 0, 27, 31, 1, P.dark);
    V.box(13, 36, 0, 17, 39, 2, P.dark);                             // the capstan the fall is led to
    V.drum(15, 37.5, 2, 5, 1.6, P.beam);
    for (const a of [0, 1, 2, 3]) V.line([15, 37.5, 5], [15 + Math.cos(a * 1.57) * 4, 37.5 + Math.sin(a * 1.57) * 4, 5], P.plankB);
    return { vox: V, pick: 0 };
  },

  /** Nessa Bell's tavern: two floors of whitewash and timber under red tiles, lit, its sign out and casks at the door. */
  tavern() {
    const V = new Vox(46, 42, 36);
    house(V, 8, 8, 0, 30, 22, 14, { timber: P.beam, lit: true, chimney: [4, 4], roof: [P.tile, P.tileB, P.tileC, P.tile] });
    sign(V, 5, 30, 0, P.red, 10);
    cask(V, 30, 33, 0); cask(V, 34, 33, 0); cask(V, 32, 33, 5, 4, 1.4); cask(V, 12, 33, 0, 4);
    V.box(16, 33, 0, 24, 35, 2, planksX(WOOD));                      // a table out front
    V.box(16, 37, 0, 24, 37, 1, P.beam);
    return { vox: V, pick: 15 };
  },

  /** Inez Salcedo's store: a low house with a striped awning over its counter, sacks, crates and casks stacked outside. */
  provisions() {
    const V = new Vox(44, 40, 26);
    house(V, 7, 6, 0, 28, 18, 9, { wall: P.wall, wallB: P.wallB, roof: [P.thatch, P.thatchB, P.thatchC, P.thatch], pitch: 0.75, eave: 2 });
    awning(V, 9, 32, 24, 9, 7, [P.green, P.white]);
    V.box(11, 27, 0, 30, 28, 2, planksX(WOOD));                      // the counter
    sacks(V, 12, 27, 3); sacks(V, 24, 27, 3);
    crate(V, 36, 20, 0, 5); crate(V, 37, 26, 0, 4); crate(V, 36, 21, 5, 4, 3);
    cask(V, 3, 24, 0); cask(V, 4, 29, 0, 4);
    return { vox: V, pick: 14 };
  },

  /** Elias Rook's office: a neat stone house with a slate roof, a flag at its door and a ship's half-model over it. */
  office() {
    const V = new Vox(44, 38, 40);
    house(V, 8, 6, 0, 26, 20, 12, { wall: P.stoneC, wallB: P.stone, foot: P.stoneB, roof: [P.slate, P.slateB, P.slate], chimney: [20, 3], lit: true });
    flagpole(V, 37, 28, 0, 26, P.blue);
    V.box(17, 26, 7, 24, 26, 8, P.gold);                             // the half-model over the door
    V.box(12, 27, 0, 13, 27, 1, P.stoneB); V.box(28, 27, 0, 29, 27, 1, P.stoneB);
    return { vox: V, pick: 14 };
  },

  /**
   * The Crown's agent (src/sim/sides.js): a whitewashed customs house under red tiles, the Crown's red flag at its door,
   * a sentry box painted in the Crown's red and white beside it, and the strongbox the prize money comes out of.
   */
  customs() {
    const V = new Vox(46, 40, 40);
    house(V, 8, 6, 0, 24, 18, 12, { wall: P.white, wallB: P.wallB, foot: P.stoneB, roof: [P.tile, P.tileB, P.tileC, P.tile], lit: true, chimney: [18, 3] });
    flagpole(V, 36, 26, 0, 26, P.red);
    V.box(33, 29, 0, 37, 33, 9, (x, y, z) => (z === 9 ? P.slate : (z >> 1) % 2 ? P.red : P.white));    // the sentry box
    V.box(34, 33, 1, 36, 33, 6, P.dark);
    V.box(17, 24, 0, 22, 25, 0, P.stoneB);                           // the step at the door
    crate(V, 10, 27, 0, 5, 4);
    V.box(11, 27, 2, 13, 27, 2, P.iron);                             // the strongbox's hasp
    return { vox: V, pick: 14 };
  },

  /**
   * The Brethren's agent (src/sim/sides.js): a tent of patched sailcloth on a spar, the black flag over it, and
   * at its mouth a table with the Articles laid out for signing, kegs and a rack of cutlasses.
   */
  quarters() {
    const V = new Vox(46, 42, 36);
    const x0 = 8, x1 = 31, y0 = 8, y1 = 24, span = y1 - y0 + 1;
    for (let s = 0; s < span; s++) {
      const d = Math.min(s + 0.5, span - s - 0.5), h = Math.round(d * 1.15);
      for (let x = x0; x <= x1; x++) {
        const c = pick([P.canvas, P.canvasB, P.canvas, P.sack], hash(x >> 2, s >> 2, 7));
        V.set(x, y0 + s, h, c); V.set(x, y0 + s, h - 1, c);
      }
      // its ends: closed at the back, its front laced back into a dark mouth
      for (let z = 0; z < h; z++) {
        V.set(x0, y0 + s, z, P.canvasB);
        V.set(x1, y0 + s, z, Math.abs(s - span / 2) < 3 && z < h - 2 ? P.dark : P.canvasB);
      }
    }
    V.box(x0 - 1, y0 + 8, 10, x1 + 1, y0 + 8, 11, P.beam);            // the ridge spar
    flagpole(V, 36, 10, 0, 24, P.tar);
    V.box(33, 24, 0, 41, 27, 3, planksX(WOOD));                      // the table at its mouth
    V.box(35, 25, 4, 38, 26, 4, P.white);                            // the Articles, and a quill
    V.set(39, 25, 5, P.dark);
    cask(V, 12, 31, 0); cask(V, 16, 32, 0, 4); cask(V, 14, 31, 5, 4, 1.4);
    V.box(22, 30, 0, 22, 30, 7, P.post); V.box(28, 30, 0, 28, 30, 7, P.post); V.box(22, 30, 6, 28, 30, 6, P.beam);   // the rack
    for (const x of [23, 25, 27]) { V.box(x, 31, 1, x, 31, 5, P.ironB); V.set(x, 31, 6, P.gold); }
    return { vox: V, pick: 13 };
  },

  /**
   * The notice board where the Tally is posted (server/tally.js): a plank board on two posts under a little shingled
   * roof, each side's roll and the Crown's wanted bills pinned to it. Its face is +y.
   */
  board() {
    const V = new Vox(28, 12, 26);
    for (const x of [3, 24]) V.box(x, 4, 0, x, 5, 18, P.post);
    V.box(3, 5, 6, 24, 5, 17, (x, y, z) => pick(WOOD, hash(x >> 1, z, 4)));
    V.box(2, 3, 19, 25, 8, 19, (x, y) => pick([P.shingle, P.shingleB], hash(x >> 1, y, 5)));
    V.box(2, 5, 20, 25, 6, 20, P.shingleB);
    // the two rolls, long sheets with their lines in ink, and the wanted bills under the Crown's red seal
    for (const [x, z0, z1] of [[5, 9, 16], [11, 9, 16]]) {
      V.box(x, 6, z0, x + 4, 6, z1, P.white);
      for (let z = z0 + 1; z < z1; z += 2) V.box(x + 1, 6, z, x + 3, 6, z, P.slateB);
    }
    for (const x of [17, 21]) {
      V.box(x, 6, 10, x + 2, 6, 15, P.tallow);
      V.box(x + 1, 6, 14, x + 1, 6, 14, P.dark);
      V.set(x + 1, 6, 11, P.red);
    }
    return { vox: V, pick: 10 };
  },

  /** Old Tom's chandlery: a tarred shack with a lean-to, an anchor against its wall, coils of rope and a hung net. */
  chandlery() {
    const V = new Vox(44, 38, 24);
    house(V, 8, 6, 0, 22, 16, 9, { wall: P.pitch, wallB: P.tar, foot: P.dark, roof: [P.shingle, P.shingleB, P.beamB], pitch: 0.7, eave: 2 });
    // the lean-to on its right
    for (let x = 30; x <= 38; x++) for (let y = 8; y <= 20; y++) V.set(x, y, 8 - Math.floor((x - 30) / 2), pick([P.canvas, P.canvasB], hash(x >> 1, y >> 2)));
    V.box(38, 8, 0, 38, 8, 3, P.post); V.box(38, 20, 0, 38, 20, 3, P.post);
    crate(V, 32, 10, 0, 4); cask(V, 34, 17, 0, 4);
    // an anchor leaned on the front wall, rope in coils, a net drying on poles
    V.line([12, 23, 0], [12, 22, 7], P.iron); V.box(10, 23, 6, 14, 23, 6, P.beam); V.line([10, 24, 1], [12, 24, 0], P.iron); V.line([14, 24, 1], [12, 24, 0], P.iron);
    V.drum(22, 26, 0, 1, 2.2, P.rope); V.drum(22, 26, 2, 2, 1.4, P.rope); V.drum(27, 27, 0, 0, 1.8, P.rope);
    V.box(3, 26, 0, 3, 26, 6, P.post); V.box(3, 34, 0, 3, 34, 6, P.post);
    for (let y = 27; y < 34; y++) for (let z = 2; z <= 6; z++) if ((y + z) % 2) V.set(3, y, z, P.rope);
    sign(V, 20, 30, 0, P.gold, 8);
    return { vox: V, pick: 13 };
  },

  /** The storehouse: a long stone warehouse with great doors on the quay side, a hoist over them and goods at its foot. */
  storehouse() {
    const V = new Vox(56, 42, 34);
    house(V, 6, 6, 0, 42, 22, 13, { wall: P.stone, wallB: P.stoneB, foot: P.stoneB, roof: [P.tile, P.tileB, P.tileC], door: 'none', pitch: 0.8 });
    V.box(20, 27, 1, 26, 27, 8, P.door); V.box(23, 27, 1, 23, 27, 8, P.dark); V.box(19, 27, 9, 27, 27, 9, P.beam);
    V.box(23, 27, 14, 23, 32, 14, P.beam); V.line([23, 32, 13], [23, 32, 8], P.rope); V.box(22, 31, 5, 24, 33, 7, pick(WOOD, 0.3));   // the hoist, a bale on its fall
    crate(V, 32, 30, 0, 5); crate(V, 38, 29, 0, 6, 5); crate(V, 33, 31, 5, 4, 3); cask(V, 12, 31, 0); cask(V, 16, 32, 0); cask(V, 14, 31, 5, 4, 1.4);
    sacks(V, 44, 30, 0);
    return { vox: V, pick: 16 };
  },

  /** The jetty: planks on piles out over the water, bollards along it, and the boat that takes her captain out. */
  jetty() {
    const V = new Vox(40, 104, 14);
    const x0 = 12, x1 = 23, y0 = 2, y1 = 86;
    V.box(x0, y0, 4, x1, y1, 4, planksX(WOOD));
    V.box(x0, y0, 3, x0, y1, 3, P.beam); V.box(x1, y0, 3, x1, y1, 3, P.beam);
    for (let y = y0 + 2; y <= y1; y += 12) for (const x of [x0, x1]) { V.box(x, y, 0, x, y, 6, P.post); V.set(x, y, 7, P.dark); }
    V.box(x0 - 2, y1 - 8, 4, x0 - 1, y1 - 8, 4, P.beam);
    // a head to it, across the end
    V.box(x0 - 6, y1 - 8, 4, x1 + 6, y1, 4, planksY(WOOD));
    for (const x of [x0 - 6, x1 + 6]) for (const y of [y1 - 8, y1]) V.box(x, y, 0, x, y, 6, P.post);
    crate(V, x0 + 2, 20, 5, 4, 3); cask(V, x1 - 3, 40, 5, 4, 1.4);
    V.drum(x0 + 3, y1 - 3, 5, 5, 1.6, P.rope);
    // the boat, made fast alongside its head
    const bx = x1 + 12, by = y1 - 16;
    for (let y = 0; y < 18; y++) {
      const half = Math.min(3.2, 0.9 + Math.sin((y + 0.5) / 18 * Math.PI) * 3.0);
      for (let x = Math.ceil(-half); x <= Math.floor(half); x++) {
        const rim = Math.abs(x) > half - 1.1 || y === 0 || y === 17;
        V.set(bx + x, by + y, 0, P.beam); V.set(bx + x, by + y, 1, rim ? P.plank : P.plankB);
        if (rim) V.set(bx + x, by + y, 2, P.plankC);
      }
      if (y === 6 || y === 11) for (let x = -2; x <= 2; x++) V.set(bx + x, by + y, 2, P.beam);   // thwarts
    }
    V.line([bx - 3, by + 9, 2], [x1 + 6, y1 - 4, 5], P.rope);
    return { vox: V, pick: 0, long: true };
  },

  /** The pitch kettle: a great iron pot on its fire, a tar barrel and a mop, where they pay her seams. */
  kettle() {
    const V = new Vox(22, 22, 12);
    V.drum(11, 11, 0, 0, 3.4, P.ember);
    for (const [x, y] of [[9, 10], [12, 12], [11, 9]]) V.set(x, y, 1, P.fire);
    V.drum(11, 11, 2, 5, 3, P.iron); V.drum(11, 11, 6, 6, 2.4, P.tar);
    for (const [x, y] of [[7, 7], [15, 7], [11, 15]]) V.line([x, y, 0], [11, 11, 7], P.ironB);
    cask(V, 18, 16, 0, 5); V.drum(18, 16, 5, 5, 1.1, P.tar);
    V.line([4, 17, 0], [6, 14, 5], P.post);
    return { vox: V, pick: 0 };
  },

  /** Spars and a spare anchor laid out by the slip: a mast in the rough, yards, and a bower on its side. */
  spars() {
    const V = new Vox(26, 60, 8);
    for (let y = 2; y < 56; y++) { for (const x of [5, 6, 7]) for (const z of [1, 2]) V.set(x, y, z, pick(TIMBER, hash(x, y >> 3))); V.set(6, y, 3, P.beam); }
    for (let y = 8; y < 44; y++) { V.set(11, y, 1, P.plankB); V.set(12, y, 1, P.plank); V.set(11, y, 2, P.plank); }
    for (let y = 14; y < 40; y++) V.set(15, y, 1, P.plankC);
    for (const y of [6, 28, 50]) V.box(3, y, 0, 16, y, 0, P.dark);
    V.line([20, 34, 1], [20, 50, 1], P.iron, 2); V.box(17, 35, 1, 23, 35, 1, P.beam);
    V.line([17, 47, 1], [20, 51, 1], P.iron); V.line([23, 47, 1], [20, 51, 1], P.iron);
    return { vox: V, pick: 0 };
  },

  /** Goods landed on the hard: crates, casks and bales under a tarpaulin. */
  goods() {
    const V = new Vox(26, 22, 12);
    crate(V, 3, 4, 0, 6, 5); crate(V, 10, 3, 0, 5); crate(V, 4, 5, 5, 4, 3); cask(V, 18, 6, 0); cask(V, 21, 10, 0, 4); cask(V, 17, 11, 0, 5);
    sacks(V, 6, 13, 0); sacks(V, 13, 14, 0);
    for (let x = 9; x <= 16; x++) for (let y = 2; y <= 8; y++) if (!V.has(x, y, 5)) V.set(x, y, 5 - (x > 14 || y < 3 ? 1 : 0), pick([P.canvas, P.canvasB], hash(x >> 1, y >> 1)));
    return { vox: V, pick: 0 };
  },

  /** A boat hauled up and turned over on trestles, her bottom being payed: a pot and a brush beside her. */
  boat() {
    const V = new Vox(18, 28, 10);
    for (const y of [7, 19]) { V.box(4, y, 0, 4, y, 2, P.post); V.box(13, y, 0, 13, y, 2, P.post); V.box(3, y, 3, 14, y, 3, P.beam); }
    for (let y = 0; y < 22; y++) {
      const half = Math.min(4.2, 1.0 + Math.sin((y + 0.5) / 22 * Math.PI) * 3.8);
      for (let z = 0; z < 4; z++) {
        const h = half * Math.sqrt(1 - (z / 4) ** 2);
        for (let x = Math.ceil(-h); x <= Math.floor(h); x++) V.set(9 + x, 3 + y, 4 + z, z === 3 || Math.abs(x) > h - 1 ? (y < 9 ? P.tar : pick([P.plank, P.plankB, P.plankC], hash(x, y >> 2, z))) : P.plankB);
      }
      V.set(9, 3 + y, 8, P.keel);
    }
    V.drum(15.5, 24, 0, 2, 1.3, P.iron); V.drum(15.5, 24, 3, 3, 0.8, P.tar);
    return { vox: V, pick: 0 };
  },

  /** The gun wharf: her spare guns laid in a row on skids, a pile of shot, and a bower anchor leaning on its stock. */
  guns() {
    const V = new Vox(30, 22, 8);
    for (const y of [5, 14]) V.box(2, y, 0, 19, y, 0, P.dark);
    for (let k = 0; k < 4; k++) {
      const x = 4 + k * 4;
      for (let y = 2; y <= 17; y++) { V.set(x, y, 1, P.iron); V.set(x + 1, y, 1, P.iron); if (y > 3 && y < 16) V.set(x + (k & 1), y, 2, P.ironB); }
      V.box(x, 2, 1, x + 1, 3, 2, P.ironB); V.set(x, 18, 1, P.iron);
    }
    for (let z = 0; z < 3; z++) for (let x = z; x < 4 - z; x++) for (let y = z; y < 4 - z; y++) V.set(23 + x, 3 + y, z, hash(x, y, z) > 0.5 ? P.iron : P.ironB);
    V.line([24, 10, 0], [24, 20, 4], P.iron, 2); V.box(21, 19, 3, 27, 19, 4, P.beam);
    V.line([21, 12, 0], [24, 9, 1], P.iron); V.line([27, 12, 0], [24, 9, 1], P.iron);
    return { vox: V, pick: 0 };
  },
};
