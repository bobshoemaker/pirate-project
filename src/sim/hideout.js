/**
 * Inside a captain's cove: a hidden anchorage among sea stacks and cliffs,
 * with terraces to build on. The same for every captain (for now), and shared
 * by the server, which checks where buildings may go, and the browser, which
 * draws it.
 *
 * The ground is a grid of HCELL art px cells. Each cell has a level: 0 is
 * water, 1 the beach and low ground, and 2 and up terraces at LEVEL_Z art px
 * above the sea. A building stands on a rectangle of cells, all on one level,
 * clear of cliff edges, the waterline and other buildings. Its footprint is
 * the same at every level, so it never outgrows its plot.
 */
import { BUILDING } from './bases.js';

export const HCELL = 4;
export const GW = 104, GH = 80;                 // cells
export const HW = GW * HCELL, HH = GH * HCELL;  // art px
export const LEVEL_Z = [0, 0, 10, 20, 31, 42];

/** Each building's footprint in cells, [across, deep], facing +y (rotation 0). */
export const FOOT = { warehouse: [8, 8], strongroom: [6, 6], battery: [7, 5], palisade: [7, 4], slipway: [5, 9] };
const SLIP_WATER = 4;                           // the seaward rows of a slipway's footprint must be water

// --------------------------------------------------------------------------
// The land, built up from rough ellipses: raised (max) or cut (set), in order.
// --------------------------------------------------------------------------
const SHAPES = [
  // [op, level, cx, cy, rx, ry, roughness]
  ['max', 1, 52, 38, 46, 32, 0.25],             // the island
  ['max', 2, 20, 38, 15, 24, 0.3],              // the western massif
  ['max', 3, 17, 31, 10, 15, 0.3],
  ['max', 4, 15, 25, 5, 7, 0.3],
  ['max', 2, 52, 27, 28, 12, 0.2],              // the northern heights, falling to the lagoon
  ['max', 3, 52, 16, 22, 10, 0.25],
  ['max', 4, 55, 11, 12, 6, 0.25],
  ['max', 5, 56, 8, 5, 3, 0.2],
  ['max', 3, 90, 49, 7, 9, 0.25],               // a stack on the east beach
  ['set', 0, 88, 20, 12, 13, 0.2],              // the channel round the north-east stack
  ['set', 4, 88, 20, 7, 8, 0.2],                // the north-east stack
  ['set', 0, 50, 50, 19, 12, 0.15],             // the lagoon
  ['set', 0, 48, 64, 7, 12, 0.15],              // its mouth, out to sea
  ['set', 0, 48, 78, 12, 7, 0.1],
  ['set', 2, 10, 66, 5, 5, 0.2],                // a lone stack off the south-west
];

/** Rope bridges between heights: cell coordinates of each end. */
export const BRIDGES = [
  [[64, 11], [83, 18]],
  [[91, 26], [90, 42]],
  [[16, 57], [12, 63]],
];

/** The waterfall: it runs south from the heights down into the lagoon, along this column of cells. */
export const FALL = { x: 55, y0: 9, y1: 41 };

/** Where her own ship lies at anchor in the lagoon, in art px, and which way she faces. */
export const MOOR = { x: 50 * HCELL, y: 50 * HCELL, heading: 0 };

function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function vnoise(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function buildLevels() {
  const lv = new Uint8Array(GW * GH);
  SHAPES.forEach(([op, level, cx, cy, rx, ry, rough], k) => {
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
      const n = vnoise(x * 0.28, y * 0.28, k + 1) + 0.5 * vnoise(x * 0.6, y * 0.6, k + 40) - 0.75;
      if (dx * dx + dy * dy > 1 + rough * n * 2) continue;
      const i = y * GW + x;
      lv[i] = op === 'max' ? Math.max(lv[i], level) : level;
    }
  });
  // wear away specks and one-cell spurs: a cell keeps its level only with company at that height
  for (let pass = 0; pass < 2; pass++) {
    const src = lv.slice();
    for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
      const l = src[y * GW + x];
      let up = 0, top = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        if (!i && !j) continue;
        const m = src[(y + j) * GW + x + i];
        if (m >= l) up++;
        else top = Math.max(top, m);
        if (m > l && (i === 0 || j === 0)) up += 0.5;
      }
      if (l > 0 && up < 3) lv[y * GW + x] = top;
      else if (l === 0 && up >= 10) lv[y * GW + x] = 1;    // fill in pinholes of sea on land
    }
  }
  for (let x = 0; x < GW; x++) { lv[x] = 0; lv[(GH - 1) * GW + x] = 0; }   // open sea all round
  for (let y = 0; y < GH; y++) { lv[y * GW] = 0; lv[y * GW + GW - 1] = 0; }
  return lv;
}

export const LEVELS = buildLevels();
export const levelAt = (cx, cy) => (cx < 0 || cy < 0 || cx >= GW || cy >= GH ? 0 : LEVELS[cy * GW + cx]);
/** The level of the ground under an art-px point. */
export const levelAtPx = (x, y) => levelAt(Math.floor(x / HCELL), Math.floor(y / HCELL));

// cells nothing may be built on: the waterfall and its stream, and the ends of the bridges
const RESERVED = new Uint8Array(GW * GH);
for (let y = FALL.y0; y <= FALL.y1; y++) for (let x = FALL.x - 2; x <= FALL.x + 2; x++) RESERVED[y * GW + x] = 1;
for (const [a, b] of BRIDGES) for (const [cx, cy] of [a, b]) {
  for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) if (x >= 0 && y >= 0 && x < GW && y < GH) RESERVED[y * GW + x] = 1;
}

/**
 * Cells a building may stand on: land with the same level all round it (so
 * not on a cliff's lip or foot) and, on the beach, two cells back from the water.
 */
export const FLAT = (() => {
  const f = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const l = levelAt(x, y);
    if (l < 1 || RESERVED[y * GW + x]) continue;
    let ok = true;
    const r = l === 1 ? 2 : 1;
    for (let j = -r; j <= r && ok; j++) for (let i = -r; i <= r && ok; i++) {
      const m = levelAt(x + i, y + j);
      if (Math.abs(i) <= 1 && Math.abs(j) <= 1 ? m !== l : m === 0) ok = false;
    }
    f[y * GW + x] = ok ? 1 : 0;
  }
  return f;
})();

/** A footprint turned to rotation r (0-3, quarter turns): [across, deep] on the grid. */
export function footprint(id, r) {
  const [w, d] = FOOT[id];
  return r % 2 ? [d, w] : [w, d];
}

/** The art-px centre of a placed building, and the heading its art faces. */
export function placedAt(id, pos) {
  const [w, d] = footprint(id, pos.r);
  const x = (pos.x + w / 2) * HCELL, y = (pos.y + d / 2) * HCELL;
  const lv = id === 'slipway' ? 1 : levelAt(pos.x + (w >> 1), pos.y + (d >> 1));
  return { x, y, heading: Math.PI / 2 + pos.r * Math.PI / 2, z: LEVEL_Z[lv] };
}

/** True if cell (i, j) of a slipway's footprint, turned r, lies in the seaward rows. */
function seaward(i, j, w, d, r) {
  if (r === 0) return j >= d - SLIP_WATER;
  if (r === 1) return i < SLIP_WATER;
  if (r === 2) return j < SLIP_WATER;
  return i >= w - SLIP_WATER;
}

/** The cells a building covers. */
function cellsOf(id, pos) {
  const [w, d] = footprint(id, pos.r), out = [];
  for (let j = 0; j < d; j++) for (let i = 0; i < w; i++) out.push([pos.x + i, pos.y + j, i, j]);
  return out;
}

/**
 * Can building `id` stand at pos { x, y, r } (top-left cell, rotation)? Null
 * if so, otherwise the reason. layout: where the others stand; `id` itself is ignored.
 */
export function canPlace(layout, id, pos) {
  if (!FOOT[id]) return 'Build what?';
  if (!pos || ![pos.x, pos.y, pos.r].every(Number.isInteger) || pos.r < 0 || pos.r > 3) return 'Where?';
  const [w, d] = footprint(id, pos.r);
  if (pos.x < 1 || pos.y < 1 || pos.x + w > GW - 1 || pos.y + d > GH - 1) return 'That’s out over the sea';
  let level = -1;
  for (const [cx, cy, i, j] of cellsOf(id, pos)) {
    const k = cy * GW + cx;
    if (id === 'slipway') {
      if (seaward(i, j, w, d, pos.r)) { if (LEVELS[k] !== 0 || RESERVED[k]) return 'A slipway has to run down into the water'; }
      else if (LEVELS[k] !== 1 || RESERVED[k]) return 'A slipway needs a beach behind it';
      continue;
    }
    if (!FLAT[k]) return LEVELS[k] === 0 ? 'That’s in the water' : RESERVED[k] ? 'Something is already there' : 'Too near a cliff edge or the water';
    if (level < 0) level = LEVELS[k];
    else if (LEVELS[k] !== level) return 'The ground isn’t level there';
  }
  const mine = new Set(cellsOf(id, pos).map(([x, y]) => y * GW + x));
  for (const [other, p] of Object.entries(layout || {})) {
    if (other === id || !p || !FOOT[other]) continue;
    for (const [x, y] of cellsOf(other, p)) if (mine.has(y * GW + x)) return `That’s where the ${BUILDING[other].name.toLowerCase()} stands`;
  }
  return null;
}

/** The nearest place building `id` fits to cell (px, py), or null. */
export function findSpot(layout, id, px, py) {
  for (let rad = 0; rad < Math.max(GW, GH); rad++) {
    for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) {
      if (Math.max(Math.abs(i), Math.abs(j)) !== rad) continue;
      for (const r of [0, 1, 2, 3]) {
        const pos = { x: px + i, y: py + j, r };
        if (!canPlace(layout, id, pos)) return pos;
      }
    }
  }
  return null;
}

/** Where the buildings a new cove starts with stand, if their captain hasn't moved them. */
const START = { warehouse: [66, 54], strongroom: [74, 56], battery: [22, 42] };
const START_FOR = { palisade: [36, 44], slipway: [34, 54] };

/**
 * A cove's layout as saved, made safe: every building that exists (at its
 * level, or because work on it has begun) gets a valid place, and nothing else does.
 */
export function cleanLayout(saved, lv, building) {
  const out = {};
  const want = Object.keys(FOOT).filter((id) => (lv[id] || 0) > 0 || !BUILDING[id].levels[0].none || building === id);
  // keep valid saved places first, then find room for the rest
  for (const id of want) {
    const p = saved?.[id];
    if (p && !canPlace(out, id, { x: p.x, y: p.y, r: p.r })) out[id] = { x: p.x, y: p.y, r: p.r };
  }
  for (const id of want) {
    if (out[id]) continue;
    const [sx, sy] = START[id] || START_FOR[id];
    const spot = findSpot(out, id, sx, sy);
    if (spot) out[id] = spot;
  }
  return out;
}
