/**
 * The inside of a captain's cove, as the browser draws it: the cliffs and
 * terraces of src/sim/hideout.js sculpted as voxels (rock in layers, grass on
 * top, vines down the faces, palms, a waterfall, rope bridges), cut into
 * tiles of sprite stacks, and the coastline as a small chart for the land and
 * shallows shader. Built once, the first time a captain goes ashore.
 */
import { HCELL, GW, GH, HW, HH, LEVELS, LEVEL_Z, levelAt, levelAtPx, vnoise, BRIDGES, FALL, FLAT, MOOR } from '../sim/hideout.js';

export const TILE = 32;                    // art px a terrain tile covers
const ZMAX = 64;

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// the palette: index 0 is empty
const PAL = [[0, 0, 0]];
const C = {};
function color(name, list) { C[name] = list.map((h) => { PAL.push(hex(h)); return PAL.length - 1; }); }
color('rock', ['#9b917f', '#ab9f8b', '#8b8172', '#b6aa94', '#7f7668']);
color('wet', ['#5f5a52', '#6c665b']);
color('grass', ['#5f9e48', '#6cb052', '#4f8c40', '#7cbd5c']);
color('moss', ['#4c7d3a', '#3f6c33']);
color('leaf', ['#2f7a45', '#3f9650', '#58b05c', '#7cc76a']);
color('trunk', ['#6b4a2e', '#7d5836']);
color('water', ['#6fc7e0', '#9adcec', '#e8f8fb', '#4fb0d2']);
color('plank', ['#8f6a42', '#7d5836', '#6b4a2e']);
color('rope', ['#c9b07a']);

function hash(x, y, z) {
  let h = (x * 73856093) ^ (y * 19349663) ^ (z * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The terrain's height in art px at a pixel, with its edges roughened so the cliffs aren't blocky. */
function pxHeight(x, y) {
  const wx = x + (vnoise(x * 0.11, y * 0.11, 91) - 0.5) * 7 + (vnoise(x * 0.37, y * 0.37, 92) - 0.5) * 2.5;
  const wy = y + (vnoise(x * 0.11, y * 0.11, 93) - 0.5) * 7 + (vnoise(x * 0.37, y * 0.37, 94) - 0.5) * 2.5;
  return LEVEL_Z[levelAtPx(wx, wy)];
}

class Vox {
  constructor() { this.v = new Uint8Array(HW * HH * ZMAX); }
  i(x, y, z) { return (z * HH + y) * HW + x; }
  set(x, y, z, c) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX) this.v[this.i(x, y, z)] = c;
  }
  get(x, y, z) { return x >= 0 && y >= 0 && z >= 0 && x < HW && y < HH && z < ZMAX ? this.v[this.i(x, y, z)] : 0; }
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function palm(V, x, y, z0, h, lean, r) {
  const a = r() * Math.PI * 2, lx = Math.cos(a) * lean, ly = Math.sin(a) * lean;
  for (let i = 0; i < h; i++) {
    const t = i / Math.max(1, h - 1), px = x + lx * t * t, py = y + ly * t * t;
    V.set(px, py, z0 + i, C.trunk[i % 2]); V.set(px + 1, py, z0 + i, C.trunk[i % 2]);
  }
  const tx = x + lx, ty = y + ly, tz = z0 + h;
  for (let k = 0; k < 7; k++) {
    const b = k / 7 * Math.PI * 2 + r() * 0.4;
    for (let d = 0; d < 8; d++) {
      const droop = Math.round((d / 7) ** 2 * 4), col = C.leaf[Math.min(3, d > 1 ? 3 - (droop >> 1) : 2)];
      const px = tx + Math.cos(b) * d, py = ty + Math.sin(b) * d;
      V.set(px, py, tz - droop, col); V.set(px + 1, py, tz - droop, col);
    }
  }
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx * dx + dy * dy + dz * dz <= 2) V.set(tx + dx, ty + dy, tz + dz, C.leaf[dz >= 0 ? 2 : 1]);
  }
}

function bush(V, x, y, z0, rad) {
  for (let dz = -rad; dz <= rad; dz++) for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
    if (dx * dx + dy * dy + dz * dz > rad * rad + 0.5) continue;
    const k = (dz + rad) / (2 * rad);
    V.set(x + dx, y + dy, z0 + rad + dz, C.leaf[k < 0.35 ? 0 : k < 0.6 ? 1 : k < 0.85 ? 2 : 3]);
  }
}

/** Sculpt the whole cove as voxels. */
function sculpt() {
  const V = new Vox(), H = new Uint8Array(HW * HH);
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) H[y * HW + x] = pxHeight(x, y);
  const h = (x, y) => (x < 0 || y < 0 || x >= HW || y >= HH ? 0 : H[y * HW + x]);
  // how far each cell is from the water, so the low ground can have a beach in front of its grass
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
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    if (H[y * HW + x] || levelAtPx(x, y) !== 1) continue;
    const cd = wd[Math.floor(y / HCELL) * GW + Math.floor(x / HCELL)] * HCELL;
    if (cd > 14 + vnoise(x * 0.09, y * 0.09, 31) * 14) V.set(x, y, 0, hash(x, y, 1) < 0.06 ? C.moss[0] : C.grass[Math.floor(vnoise(x * 0.3, y * 0.3, 5) * 2.4 + hash(x, y, 2) * 1.6) % 4]);
  }
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const top = H[y * HW + x];
    if (!top) continue;
    const low = Math.min(h(x - 1, y), h(x + 1, y), h(x, y - 1), h(x, y + 1));
    const face = low < top;
    // a vine hangs down some of the faces
    const vine = face && hash(x, y, 7) < 0.16 ? 2 + Math.floor(hash(x, y, 8) * Math.min(12, top - low)) : 0;
    for (let z = 0; z < top; z++) {
      let c;
      if (z === top - 1) c = hash(x, y, 1) < 0.08 ? C.moss[0] : C.grass[Math.floor(vnoise(x * 0.3, y * 0.3, 5) * 2.4 + hash(x, y, 2) * 1.6) % 4];
      else if (z === top - 2 && face && hash(x, y, z) < 0.6) c = C.moss[(x + y) & 1];
      else if (vine && z >= top - 1 - vine) c = C.leaf[(z + x) % 3 === 0 ? 0 : 1];
      else if (z < 2) c = C.wet[(x + y + z) & 1];
      else {
        const band = Math.floor((z + vnoise(x * 0.08, y * 0.08, 11) * 3) / 3);
        c = C.rock[(band * 3 + (hash(x, y, z) < 0.2 ? 1 : 0)) % 5];
      }
      V.set(x, y, z, c);
    }
    // tufts on the grass
    if (hash(x, y, 9) < 0.05 && !face) V.set(x, y, top, C.grass[3]);
  }

  // the waterfall: a stream along the heights, falling over each cliff on its way to the lagoon
  for (let y = FALL.y0 * HCELL; y <= FALL.y1 * HCELL + 3; y++) {
    const fx0 = FALL.x * HCELL + 1 + Math.round(Math.sin(y * 0.11) * 2.5 + Math.sin(y * 0.037 + 1) * 2);
    for (let x = fx0 - 1; x <= fx0 + 2; x++) {
      const here = h(x, y), next = h(x, y + 1);
      if (here > 0) V.set(x, y, here - 1, C.water[hash(x, y, 3) < 0.25 ? 2 : (x + y) % 2]);
      if (next < here) for (let z = next; z < here; z++) V.set(x, y + 1, z, C.water[hash(x, z, y) < 0.35 ? 2 : 1]);
    }
  }

  // rope bridges, sagging between the heights
  for (const [[ax, ay], [bx, by]] of BRIDGES) {
    const x0 = ax * HCELL + 2, y0 = ay * HCELL + 2, x1 = bx * HCELL + 2, y1 = by * HCELL + 2;
    const z0 = LEVEL_Z[levelAt(ax, ay)], z1 = LEVEL_Z[levelAt(bx, by)];
    const len = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(len * 2), sag = len * 0.07;
    const px = -(y1 - y0) / len, py = (x1 - x0) / len;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t - sag * Math.sin(Math.PI * t);
      const plank = Math.floor(t * len) % 3 !== 2;
      for (let s = -1.5; s <= 1.5; s += 0.5) if (plank) V.set(x + px * s, y + py * s, z, C.plank[Math.floor(t * len) % 2]);
      for (const s of [-2, 2]) V.set(x + px * s, y + py * s, z + 3 - Math.sin(Math.PI * t), C.rope[0]);
    }
    for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z1]]) for (const s of [-2, 2]) for (let k = 0; k < 5; k++) V.set(x + px * s, y + py * s, z + k, C.plank[2]);
  }

  // palms and bushes on ground nothing can be built on: cliff lips, the backs of beaches
  const r = rng(1715);
  for (let cy = 0; cy < GH; cy++) for (let cx = 0; cx < GW; cx++) {
    const l = levelAt(cx, cy);
    if (l < 1 || FLAT[cy * GW + cx]) continue;
    const x = cx * HCELL + 1 + Math.floor(r() * 2), y = cy * HCELL + 1 + Math.floor(r() * 2), z = h(x, y);
    if (LEVEL_Z[l] !== z || Math.abs(cx - FALL.x) < 3) continue;
    const roll = r();
    if (roll < 0.11) palm(V, x, y, z, 8 + Math.floor(r() * 5), 1.5 + r() * 2.5, r);
    else if (roll < 0.2 && l > 1) bush(V, x, y, z, 1 + Math.floor(r() * 2));
  }
  return V;
}

/** Normals from which faces of each voxel are open to the air. */
function normalOf(V, x, y, z) {
  let nx = 0, ny = 0, nz = 0;
  if (!V.get(x - 1, y, z)) nx -= 1;
  if (!V.get(x + 1, y, z)) nx += 1;
  if (!V.get(x, y - 1, z)) ny -= 1;
  if (!V.get(x, y + 1, z)) ny += 1;
  if (!V.get(x, y, z + 1)) nz += 1.2;
  if (!nx && !ny && !nz) nz = 1;
  const l = Math.hypot(nx, ny, nz);
  return [nx / l, ny / l, nz / l];
}

/**
 * The coast as a distance field, in the chart format the land shader reads
 * (one byte a cell, 128 at the shore, 2 art px a step), reaching MARGIN cells
 * out beyond the cove so the sea deepens away from it.
 */
const MARGIN = 40;
function coastField() {
  const land = (x, y) => levelAt(x, y) > 0;
  const edge = [];
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const l = land(x, y);
    if (land(x - 1, y) !== l || land(x + 1, y) !== l || land(x, y - 1) !== l || land(x, y + 1) !== l) edge.push([x, y, l]);
  }
  const w = GW + 2 * MARGIN, h = GH + 2 * MARGIN, bytes = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = i - MARGIN, y = j - MARGIN, l = land(x, y);
    let best = 1e9;
    for (const [ex, ey, el] of edge) if (el !== l) { const d = (ex - x) ** 2 + (ey - y) ** 2; if (d < best) best = d; }
    const d = (Math.sqrt(best) - 0.5) * HCELL * (l ? -1 : 1);
    bytes[j * w + i] = Math.max(0, Math.min(255, Math.round(128 + d / 2)));
  }
  return { bytes, w, h };
}

/**
 * Build the cove's terrain for a renderer: { tiles: [stack], chart } where
 * chart is the renderer's chart object for the cove's coast.
 */
export function buildHideout(renderer) {
  const V = sculpt();
  const tiles = [];
  for (let ty = 0; ty < HH / TILE; ty++) for (let tx = 0; tx < HW / TILE; tx++) {
    let count = 0;
    for (let z = ZMAX - 1; z >= 0 && !count; z--) {
      for (let y = 0; y < TILE && !count; y++) for (let x = 0; x < TILE; x++) if (V.get(tx * TILE + x, ty * TILE + y, z)) { count = z + 1; break; }
    }
    if (!count) continue;
    const W = TILE * count, img = new ImageData(W, TILE), nrm = new ImageData(W, TILE);
    for (let z = 0; z < count; z++) for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const gx = tx * TILE + x, gy = ty * TILE + y, c = V.get(gx, gy, z);
      if (!c) continue;
      const o = (y * W + z * TILE + x) * 4, [r, g, b] = PAL[c], [nx, ny, nz] = normalOf(V, gx, gy, z);
      img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = 255;
      nrm.data[o] = (nx * 0.5 + 0.5) * 255; nrm.data[o + 1] = (ny * 0.5 + 0.5) * 255; nrm.data[o + 2] = (nz * 0.5 + 0.5) * 255; nrm.data[o + 3] = 255;
    }
    const meta = { file: `hideout ${tx},${ty}`, w: TILE, h: TILE, count, cols: count, res: 1 };
    tiles.push({ tex: renderer.texture(img, meta, nrm), x: tx * TILE + TILE / 2, y: ty * TILE + TILE / 2, heading: Math.PI / 2, ao: 0, shallows: false, foamRing: 0 });   // no darkening at the foot: the grass on the low ground starts there
  }
  const f = coastField();
  const chart = renderer.makeChart(f.bytes, f.w, f.h, HCELL, { rough: 0.25, origin: [-MARGIN * HCELL, -MARGIN * HCELL] });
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

/** The cove's middle, where the camera starts. */
export const CENTRE = { x: HW / 2, y: HH / 2 + 8 };
export { MOOR };
