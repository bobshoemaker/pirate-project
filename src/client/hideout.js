/**
 * The inside of a captain's cove, as the browser draws it: the terraces of
 * src/sim/hideout.js sculpted as voxels in the same style as the islands at
 * sea (tools/build_assets.py build_island): bright grass that lightens with
 * height, slopes that step down a voxel at a time, grey rock where they are
 * steep, sand round the shore, round leafy trees and palms, soft lighting.
 * Then the waterfall and the rope bridges, all cut into tiles of sprite
 * stacks, and the coastline as a small chart for the land and shallows
 * shader. Built the first time a captain goes ashore, and again (only the
 * tiles that change) when a building goes up or moves: the trees under it are
 * felled and the ground levelled.
 */
import { HCELL, GW, GH, HW, HH, LEVEL_Z, vnoise, cellsOf, normPos } from '../sim/hideout.js';

export const TILE = 32;                    // art px a terrain tile covers
const ZMAX = 64;

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// the palette (the islands' own colours): index 0 is empty
const PAL = [[0, 0, 0]];
const C = {};
function color(name, list) { C[name] = list.map((h) => { PAL.push(hex(h)); return PAL.length - 1; }); }
color('sand', ['#d9c182', '#ecd99f', '#f3e4b4']);
color('grass', ['#3f8f4a', '#4fa652', '#62b85a', '#79c766', '#8fd472']);
color('rock', ['#5d626c', '#747a85', '#8d939d', '#a7adb6']);
color('leaf', ['#2f7a45', '#3f9650', '#58b05c', '#7cc76a']);
color('trunk', ['#6b4a2e', '#7d5836']);
color('dirt', ['#7a6a4a']);
color('water', ['#6fc7e0', '#9adcec', '#e8f8fb', '#4fb0d2']);
color('plank', ['#8f6a42', '#7d5836', '#6b4a2e']);
color('rope', ['#c9b07a']);

function hash(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The level's height in art px at a pixel, with its edges roughened so the terraces aren't blocky. */
function pxHeight(cove, x, y) {
  const wx = x + (vnoise(x * 0.11, y * 0.11, 91) - 0.5) * 7 + (vnoise(x * 0.37, y * 0.37, 92) - 0.5) * 2.5;
  const wy = y + (vnoise(x * 0.11, y * 0.11, 93) - 0.5) * 7 + (vnoise(x * 0.37, y * 0.37, 94) - 0.5) * 2.5;
  return LEVEL_Z[cove.levelAtPx(wx, wy)];
}

class Vox {
  constructor() { this.v = new Uint8Array(HW * HH * ZMAX); }
  i(x, y, z) { return (z * HH + y) * HW + x; }
  set(x, y, z, c) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX) this.v[this.i(x, y, z)] = c;
  }
  get(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX ? this.v[this.i(x, y, z)] : 0; }
  ball(cx, cy, cz, r, col) {
    for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dy * dy + dz * dz <= r * r + 0.3) this.set(cx + dx, cy + dy, cz + dz, col(dx, dy, dz));
    }
  }
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** A palm, as on the islands: a leaning trunk and drooping fronds. */
function palm(V, x, y, z0, h, lean, r) {
  const a = r() * Math.PI * 2, lx = Math.cos(a) * lean, ly = Math.sin(a) * lean;
  for (let i = 0; i < h; i++) {
    const t = i / Math.max(1, h - 1), px = x + lx * t * t, py = y + ly * t * t, c = C.trunk[i % 2];
    V.set(px, py, z0 + i, c); V.set(px + 1, py, z0 + i, c); V.set(px, py + 1, z0 + i, c);
  }
  const tx = x + lx, ty = y + ly, tz = z0 + h;
  for (let k = 0; k < 7; k++) {
    const b = k / 7 * Math.PI * 2 + r() * 0.4;
    for (let d = 0; d < 8; d++) {
      const droop = Math.round((d / 7) ** 2 * 4), col = C.leaf[Math.min(3, d > 1 ? 3 - (droop >> 1) : 2)];
      const px = tx + Math.cos(b) * d, py = ty + Math.sin(b) * d;
      V.set(px, py, tz - droop, col); V.set(px + 1, py, tz - droop, col); V.set(px, py + 1, tz - droop, col);
    }
  }
  V.ball(tx, ty, tz, 1.5, (dx, dy, dz) => C.leaf[dz >= 0 ? 2 : 1]);
}

/** A round leafy tree, as on the islands: a short trunk under a ball of leaves, lit from above. */
function tree(V, x, y, z0, rad, r) {
  const trunk = 2 + Math.floor(r() * 3);
  for (let i = 0; i < trunk; i++) { V.set(x, y, z0 + i, C.trunk[0]); V.set(x + 1, y, z0 + i, C.trunk[0]); }
  V.ball(x, y, z0 + trunk + rad * 0.6, rad, (dx, dy, dz) => {
    const k = (dz + rad) / (2 * rad);
    let i = k < 0.3 ? 0 : k < 0.55 ? 1 : k < 0.82 ? 2 : 3;
    if ((((dx * 3 + dy * 5 + dz * 7) % 11) + 11) % 11 === 0 && i > 0) i--;
    return C.leaf[i];
  });
}

/** Sculpt the whole cove as voxels. covered: cells buildings stand on (cleared of trees and levelled), or null. */
function sculpt(cove, covered = null) {
  const V = new Vox(), N = HW * HH;
  const levelAt = (cx, cy) => cove.levelAt(cx, cy), levelAtPx = (x, y) => cove.levelAtPx(x, y), FLAT = covered ? cove.flat.map((f, i) => f | covered[i]) : cove.flat;
  const nearBridge = (cx, cy) => cove.bridges.some(([a, b]) => [a, b].some(([bx, by]) => Math.abs(cx - bx) <= 2 && Math.abs(cy - by) <= 2));
  // T: the top voxel of each column, -1 for water. Each terrace's height, then its edges cut back
  // into slopes that step down a voxel at a time, steeper in some places than others (a chamfer
  // sweep, both ways). Ground that can be built on and the ends of the bridges keep their full
  // height; so does a building's pad, cut or built up to the level it stands at (cov: level + 1
  // for each cell under a building, 255 under a careenage, which keeps the ground as it is).
  const K = new Float32Array(N);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) K[y * HW + x] = 1.6 + vnoise(x * 0.045, y * 0.045, 55) * 2.4;
  const tops = (cov) => {
    const H0 = new Float32Array(N), H = new Float32Array(N), T = new Int16Array(N);
    for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
      const i = y * HW + x, c = cov ? cov[Math.floor(y / HCELL) * GW + Math.floor(x / HCELL)] : 0;
      H0[i] = H[i] = c && c !== 255 ? LEVEL_Z[c - 1] : pxHeight(cove, x, y);
    }
    const relax = (x, y, nx, ny, d) => {
      if (nx < 0 || ny < 0 || nx >= HW || ny >= HH) return;
      const i = y * HW + x, v = H[ny * HW + nx] + K[i] * d;
      if (v < H[i]) H[i] = v;
    };
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) { relax(x, y, x - 1, y, 1); relax(x, y, x, y - 1, 1); relax(x, y, x - 1, y - 1, 1.41); relax(x, y, x + 1, y - 1, 1.41); }
      for (let y = HH - 1; y >= 0; y--) for (let x = HW - 1; x >= 0; x--) { relax(x, y, x + 1, y, 1); relax(x, y, x, y + 1, 1); relax(x, y, x + 1, y + 1, 1.41); relax(x, y, x - 1, y + 1, 1.41); }
    }
    for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
      const i = y * HW + x, cx = Math.floor(x / HCELL), cy = Math.floor(y / HCELL), c = cov ? cov[cy * GW + cx] : 0;
      const pad = c && c !== 255;
      if (levelAtPx(x, y) === 0 && H0[i] === 0 && !pad) { T[i] = -1; continue; }
      const h = pad || cove.flat[cy * GW + cx] || nearBridge(cx, cy) ? H0[i] : Math.floor(H[i]);
      T[i] = Math.max(0, h - 1);
    }
    return T;
  };
  const T = tops(covered), Tw = covered ? tops(null) : T;   // Tw: as if nothing were built, for where the trees grow
  const t = (x, y) => (x < 0 || y < 0 || x >= HW || y >= HH ? -1 : T[y * HW + x]);
  const tw = (x, y) => (x < 0 || y < 0 || x >= HW || y >= HH ? -1 : Tw[y * HW + x]);   // as if nothing were built

  // how far each cell is from the water, for the beaches
  const wd = new Float32Array(GW * GH).fill(1e9), queue = [];
  for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < GW; cx++) if (!levelAt(cx, cy)) { wd[cy * GW + cx] = 0; queue.push(cx, cy); }
  for (let q = 0; q < queue.length; q += 2) {
    const cx = queue[q], cy = queue[q + 1], d = wd[cy * GW + cx];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || wd[ny * GW + nx] <= d + 1) continue;
      wd[ny * GW + nx] = d + 1; queue.push(nx, ny);
    }
  }
  const beach = (x, y) => wd[Math.floor(y / HCELL) * GW + Math.floor(x / HCELL)] * HCELL < 12 + vnoise(x * 0.09, y * 0.09, 31) * 14;

  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const top = T[y * HW + x];
    if (top < 0) continue;
    const low = Math.min(t(x - 1, y), t(x + 1, y), t(x, y - 1), t(x, y + 1));
    const steep = top - low >= 3;
    const cell = Math.floor(y / HCELL) * GW + Math.floor(x / HCELL);
    const sandy = top <= 1 && beach(x, y);
    const rocky = !FLAT[cell] && top >= 8 && vnoise(x * 0.06, y * 0.06, 77) + (hash(x, y, 4) - 0.5) * 0.08 > 0.64;
    for (let z = 0; z <= top; z++) {
      let c;
      if (sandy) c = C.sand[z === top ? (vnoise(x * 0.3, y * 0.3, 8) + hash(x, y, 5) * 0.3 > 0.75 ? 2 : 1) : 0];
      else if (z === top) {
        if (rocky) c = C.rock[hash(x, y, 6) < 0.3 ? 2 : 3];
        else {
          let g = Math.max(1, Math.min(4, 2 + Math.floor((top + (vnoise(x * 0.05, y * 0.05, 9) - 0.5) * 14) / 12)));   // the low ground bright too, in soft patches
          if ((x * 5 + y * 3) % 13 === 0) g = Math.min(4, g + 1);
          c = C.grass[g];
        }
      } else if (z >= top - 1 && !rocky) c = C.grass[0];
      else if (steep || rocky) {
        const f = z / Math.max(1, top);
        let i = z < 2 ? 0 : f < 0.45 ? 1 : f < 0.8 ? 2 : 3;
        if ((x * 3 + y * 7 + z * 5) % 9 === 0) i = Math.max(0, i - 1);
        c = C.rock[i];
      } else c = C.dirt[0];
      V.set(x, y, z, c);
    }
  }

  // the stream: along its path from the heights, falling over each step on its way down to the bay
  const path = cove.fall || [];
  const pts = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const [ax, ay] = path[k], [bx, by] = path[k + 1];
    for (let f = 0; f < HCELL; f++) pts.push([(ax + (bx - ax) * f / HCELL + 0.5) * HCELL, (ay + (by - ay) * f / HCELL + 0.5) * HCELL]);
  }
  for (let k = 0; k < pts.length; k++) {
    // it wanders a little across its course
    const [px, py] = pts[k], [qx, qy] = pts[Math.min(pts.length - 1, k + 1)];
    const len = Math.hypot(qx - px, qy - py) || 1, nx = -(qy - py) / len, ny = (qx - px) / len;
    const w = Math.sin(k * 0.11) * 2 + Math.sin(k * 0.037 + 1) * 1.5;
    for (let s = -1.5; s <= 1.5; s += 0.5) {
      const x = Math.round(px + nx * (w + s)), y = Math.round(py + ny * (w + s));
      const x2 = Math.round(qx + nx * (w + s)), y2 = Math.round(qy + ny * (w + s));
      const here = t(x, y), next = t(x2, y2);
      if (here >= 0) V.set(x, y, here, C.water[hash(x, y, 3) < 0.25 ? 2 : (x + y) % 2]);
      if (next < here) for (let z = Math.max(0, next + 1); z <= here; z++) V.set(x2, y2, z, C.water[hash(x, z, y) < 0.35 ? 2 : 1]);
    }
  }

  // rope bridges, sagging between the heights
  for (const [[ax, ay], [bx, by]] of cove.bridges) {
    const x0 = ax * HCELL + 2, y0 = ay * HCELL + 2, x1 = bx * HCELL + 2, y1 = by * HCELL + 2;
    const z0 = LEVEL_Z[levelAt(ax, ay)], z1 = LEVEL_Z[levelAt(bx, by)];
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(len * 2), sag = len * 0.07;
    const px = -(y1 - y0) / len, py = (x1 - x0) / len;
    for (let i = 0; i <= n; i++) {
      const f = i / n, x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f, z = z0 + (z1 - z0) * f - sag * Math.sin(Math.PI * f);
      const plank = Math.floor(f * len) % 3 !== 2;
      for (let s = -1.5; s <= 1.5; s += 0.5) if (plank) V.set(x + px * s, y + py * s, z, C.plank[Math.floor(f * len) % 2]);
      for (const s of [-2, 2]) V.set(x + px * s, y + py * s, z + 3 - Math.sin(Math.PI * f), C.rope[0]);
    }
    for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z1]]) for (const s of [-2, 2]) for (let k = 0; k < 5; k++) V.set(x + px * s, y + py * s, z + k, C.plank[2]);
  }

  // trees on everything that can't be built on, palms along the beaches; none on the stream or the bridge ends
  const r = rng(1715), placed = [];
  // a tree where a building stands is felled: still drawn from the same numbers, so the others stay put, but into nowhere
  const NOWHERE = { set() {}, ball() {} };
  const felled = (x, y, d) => {
    if (!covered) return false;
    for (let cy = Math.floor((y - d) / HCELL); cy <= Math.floor((y + d) / HCELL); cy++) for (let cx = Math.floor((x - d) / HCELL); cx <= Math.floor((x + d) / HCELL); cx++) {
      if (cx >= 0 && cy >= 0 && cx < GW && cy < GH && covered[cy * GW + cx]) return true;
    }
    return false;
  };
  const clear = (x, y, d) => placed.every(([px, py]) => (x - px) ** 2 + (y - py) ** 2 >= d * d);
  for (let k = 0; k < 9000; k++) {
    const x = 3 + Math.floor(r() * (HW - 6)), y = 3 + Math.floor(r() * (HH - 6));
    const top = tw(x, y), cx = Math.floor(x / HCELL), cy = Math.floor(y / HCELL);
    if (top < 0 || cove.flat[cy * GW + cx] || cove.reserved[cy * GW + cx] || nearBridge(cx, cy)) continue;   // as if nothing were built, so the trees stand where they always did
    if (Math.min(tw(x - 2, y), tw(x + 2, y), tw(x, y - 2), tw(x, y + 2)) < 0) continue;      // not right on the waterline
    if (top <= 1 && beach(x, y)) {
      if (!clear(x, y, 9) || r() > 0.5) continue;
      placed.push([x, y]);
      palm(felled(x, y, 14) ? NOWHERE : V, x, y, top + 1, 7 + Math.floor(r() * 6), 2 + r() * 3, r);
    } else {
      const rad = 3 + Math.floor(r() * 3);
      if (!clear(x, y, rad + 3)) continue;
      placed.push([x, y]);
      tree(felled(x, y, rad + 3) ? NOWHERE : V, x, y, top + 1, rad, r);
    }
  }
  return V;
}

/**
 * Soft normals, as the islands have: from the shape of the solid around each
 * voxel (2 voxels each way), so slopes and treetops shade smoothly. Whatever
 * stands on the ground continues into it.
 */
const W5 = [1, 2, 3, 2, 1];
function normalOf(V, x, y, z) {
  let nx = 0, ny = 0, nz = 0;
  for (let dz = -2; dz <= 2; dz++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    if (!dx && !dy && !dz) continue;
    const zz = z + dz;
    if (!(zz < 0 || V.get(x + dx, y + dy, zz))) continue;
    const w = W5[dx + 2] * W5[dy + 2] * W5[dz + 2];
    nx -= dx * w; ny -= dy * w; nz -= dz * w;
  }
  const l = Math.hypot(nx, ny, nz);
  return l < 1e-3 ? [0, 0, 1] : [nx / l, ny / l, nz / l];
}

/**
 * The coast as a distance field, in the chart format the land shader reads
 * (one byte a cell, 128 at the shore, 2 art px a step), reaching PAD cells
 * out beyond the cove so the sea deepens away from it.
 */
const PAD = 40;
function coastField(cove) {
  const w = GW + 2 * PAD, h = GH + 2 * PAD;
  const L = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) L[j * w + i] = cove.landAt(i - PAD, j - PAD) ? 1 : 0;
  // how far each cell is from the nearest cell of the other kind (land or sea): a chamfer sweep, both ways
  const D = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const x = i % w, y = (i / w) | 0, l = L[i];
    const other = (x > 0 && L[i - 1] !== l) || (x < w - 1 && L[i + 1] !== l) || (y > 0 && L[i - w] !== l) || (y < h - 1 && L[i + w] !== l);
    D[i] = other ? 1 : 1e9;
  }
  const step = (i, j, c) => { if (L[j] === L[i] && D[j] + c < D[i]) D[i] = D[j] + c; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (x > 0) step(i, i - 1, 1);
    if (y > 0) { step(i, i - w, 1); if (x > 0) step(i, i - w - 1, Math.SQRT2); if (x < w - 1) step(i, i - w + 1, Math.SQRT2); }
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (x < w - 1) step(i, i + 1, 1);
    if (y < h - 1) { step(i, i + w, 1); if (x < w - 1) step(i, i + w + 1, Math.SQRT2); if (x > 0) step(i, i + w - 1, Math.SQRT2); }
  }
  const bytes = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const d = (Math.min(D[i], 200) - 0.5) * HCELL * (L[i] ? -1 : 1);
    bytes[i] = Math.max(0, Math.min(255, Math.round(128 + d / 2)));
  }
  return { bytes, w, h };
}

/** A quick hash of a tile's pixels, to tell whether it changed. */
function checksum(d) {
  let h = 2166136261;
  for (let i = 0; i < d.length; i += 4) h = Math.imul(h ^ (d[i] | d[i + 1] << 8 | d[i + 2] << 16), 16777619);
  return h >>> 0;
}

/**
 * Build the cove's terrain for a renderer: { tiles: [stack], chart } where
 * chart is the renderer's chart object for the cove's coast. layout: where
 * the buildings stand (trees felled and ground levelled under them). old: the
 * scene this replaces, whose coast and unchanged tiles are kept.
 */
export function buildHideout(renderer, cove, layout = null, old = null) {
  let covered = null;
  for (const [id, p] of Object.entries(layout || {})) {
    const pos = normPos(id, p);
    if (!pos) continue;
    covered ??= new Uint8Array(GW * GH);
    const mark = id === 'slipway' ? 255 : cove.standLevel(id, pos) + 1;   // a careenage keeps its beach as it is
    for (const [cx, cy] of cellsOf(id, pos)) if (cx >= 0 && cy >= 0 && cx < GW && cy < GH) covered[cy * GW + cx] = mark;
  }
  const V = sculpt(cove, covered);
  const tiles = [], kept = new Set();
  const was = new Map((old?.tiles || []).map((t) => [t.key, t]));
  // each tile takes a voxel of its neighbours' ground all round, so they overlap and no gap opens between them as the camera turns
  const P = 1, T = TILE + 2 * P;
  for (let ty = 0; ty < HH / TILE; ty++) for (let tx = 0; tx < HW / TILE; tx++) {
    const x0 = tx * TILE - P, y0 = ty * TILE - P;
    let count = 0;
    for (let z = ZMAX - 1; z >= 0 && !count; z--) {
      for (let y = 0; y < TILE && !count; y++) for (let x = 0; x < TILE; x++) if (V.get(tx * TILE + x, ty * TILE + y, z)) { count = z + 1; break; }
    }
    if (!count) continue;
    const W = T * count, img = new ImageData(W, T), nrm = new ImageData(W, T);
    for (let z = 0; z < count; z++) for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const gx = x0 + x, gy = y0 + y, c = V.get(gx, gy, z);
      if (!c) continue;
      const open = !V.get(gx - 1, gy, z) || !V.get(gx + 1, gy, z) || !V.get(gx, gy - 1, z) || !V.get(gx, gy + 1, z) || !V.get(gx, gy, z + 1);
      const o = (y * W + z * T + x) * 4, [r, g, b] = PAL[c], [nx, ny, nz] = open ? normalOf(V, gx, gy, z) : [0, 0, 1];   // buried voxels are never seen
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
      nrm.data[o] = (nx * 0.5 + 0.5) * 255; nrm.data[o + 1] = (ny * 0.5 + 0.5) * 255; nrm.data[o + 2] = (nz * 0.5 + 0.5) * 255; nrm.data[o + 3] = 255;
    }
    const key = `${tx},${ty}`, sum = `${checksum(img.data)}:${checksum(nrm.data)}`, prev = was.get(key);
    if (prev && prev.sum === sum) { tiles.push(prev); kept.add(prev); continue; }   // nothing changed here
    const meta = { file: `hideout ${key}`, w: T, h: T, count, cols: count, res: 1 };
    tiles.push({ key, sum, tex: renderer.texture(img, meta, nrm), x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2, heading: Math.PI / 2, ao: -1, shallows: false, foamRing: 0 });   // no darkening at the foot: the grass on the low ground starts there
  }
  for (const t of was.values()) if (!kept.has(t)) renderer.dropTexture(t.tex);
  if (old) return { tiles, chart: old.chart };
  const f = coastField(cove);
  const chart = renderer.makeChart(f.bytes, f.w, f.h, HCELL, { rough: 0.25, origin: [-PAD * HCELL, -PAD * HCELL], terrain: true });
  return { tiles, chart };
}

/** A flat outline of a footprint, green where it fits and red where it doesn't, made once per size. */
const plates = new Map();
export function plate(renderer, w, d, ok) {
  const key = `${w}x${d}:${ok}`;
  if (plates.has(key)) return plates.get(key);
  const W = w * HCELL, D = d * HCELL, img = new ImageData(W, D), nrm = new ImageData(W, D);
  const col = ok ? [243, 214, 120] : [240, 84, 66];
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const border = x <= 0 || y <= 0 || x >= W - 1 || y >= D - 1;
    const fill = (x + y) % 3 === 0;
    if (!border && !fill) continue;
    const o = (y * W + x) * 4;
    img.data.set([...col.map((v) => (border ? v : v * 0.85)), 255], o);
    nrm.data.set([128, 128, 255, 255], o);
  }
  const t = renderer.texture(img, { file: 'plate', w: W, h: D, count: 1, cols: 1, res: 1 }, nrm);
  plates.set(key, t);
  return t;
}

