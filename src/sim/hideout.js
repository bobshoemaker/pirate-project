/**
 * Inside a captain's cove: the land round their anchorage, close up, with
 * terraces to build on. Each cove's is made from the real coast around it on
 * the chart, so a cove on a small island is an island inside too, and one on
 * the Main is a stretch of shore with the land climbing away inland. A bay is
 * cut into the shore for her to lie in, and each cove gets its own scatter of
 * sea stacks, rope bridges out to them and a stream falling from the heights
 * (seeded by the cove's id). The same code runs on the server, which checks
 * where buildings may go, and in the browser, which draws it.
 *
 * The ground is a grid of HCELL art px cells. Each cell has a level: 0 is
 * water, 1 the beach and low ground, and 2 and up terraces at LEVEL_Z art px
 * above the sea. A building stands on a rectangle of cells, all on one level,
 * clear of edges, the waterline and other buildings, inside the part of the
 * grid the camera can reach (MARGIN cells in from its edge; beyond that the
 * land falls away to a beach so nothing ends in a wall). Its footprint is the
 * same at every level, so it never outgrows its plot.
 */
import { BUILDING, coveToWorld } from './bases.js';

export const HCELL = 4;
export const GW = 128, GH = 104;                // cells, the margin included
export const MARGIN = 12;                       // cells round the edge the camera doesn't go
export const HW = GW * HCELL, HH = GH * HCELL;  // art px
export const LEVEL_Z = [0, 0, 10, 20, 31, 42];

/** Each building's footprint in cells, [across, deep], facing +y (rotation 0). */
export const FOOT = { warehouse: [8, 8], strongroom: [6, 6], battery: [7, 5], palisade: [7, 4], slipway: [5, 9] };
const SLIP_WATER = 4;                           // the seaward rows of a slipway's footprint must be water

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
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function seedOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/** Distance in cells (4-way steps) from every cell where `from` holds, over cells where `through` holds. */
function bfs(from, through) {
  const d = new Float32Array(GW * GH).fill(1e9), q = [];
  for (let i = 0; i < GW * GH; i++) if (from(i)) { d[i] = 0; q.push(i); }
  for (let k = 0; k < q.length; k++) {
    const i = q[k], x = i % GW, y = (i / GW) | 0;
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy, j = ny * GW + nx;
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH || d[j] <= d[i] + 1 || !through(j)) continue;
      d[j] = d[i] + 1; q.push(j);
    }
  }
  return d;
}

/** The anchor: where the cove's shore point lies on the grid. */
export const AX = GW / 2, AY = Math.round(GH * 0.6);

/**
 * The cove as it is marked at sea: not a copy of its inside, but a sketch of
 * it on the real shore. A lagoon the shape of its bay is let into the coast,
 * with the arms of land either side of its mouth, its sea stacks stand off it
 * as rocks, and its buildings stand round the lagoon at their own size, each
 * on the side of the bay its captain put it on inside. Local frame: x across
 * and y seaward from the shore point, world px; MARK.a world px to a cell of
 * the inside for the bay and the stacks; the box it all keeps within: x0, y0, w, h.
 */
export const MARK = { a: 2.4, x0: -150, y0: -140, w: 300, h: 260 };

/** A point of the local frame in the world. b: { jx, jy, heading }. */
export function markToWorld(b, x, y) { return coveToWorld(b.jx, b.jy, b.heading, x, y); }

/**
 * The sketch: { lagoon: { x, y, rx, ry }, arms: [{ x, y, rx, ry }], islets: [{ x, y, r }],
 * placed: [{ id, x, y, heading, r }], dist(x, y) } in the local frame, dist being
 * the coast with the lagoon let in (as chart.dist: negative on land).
 * layout: where the buildings stand inside (cleaned against this cove).
 */
export function markOf(cove, b, chart, layout) {
  const a = MARK.a, S = cove.seed % 997, bay = cove.bay;
  const RX = bay.rx * a, RY = bay.ry * a;
  const lagoon = { x: (bay.x + 0.5 - AX) * a * 0.5, y: -RY * 0.72, rx: RX, ry: RY };
  const arms = [-1, 1].map((side) => ({ x: lagoon.x + side * RX * 0.8, y: lagoon.y + RY * 0.85, rx: RX * 0.55, ry: RY * 0.75 }));
  const mouth = Math.max(RX * 0.3, 8);
  const ell = (e, x, y) => (Math.hypot((x - e.x) / e.rx, (y - e.y) / e.ry) - 1) * Math.min(e.rx, e.ry);
  const wob = (x, y, k) => (vnoise(x * 0.09, y * 0.09, S + k) - 0.5) * 5;
  const islets = [], pads = [];
  // on a cay with little land round the bay, a horseshoe of ground round the lagoon (as inside)
  let ring = 0;
  for (let k = 0; k < 24; k++) {
    const t = Math.PI * (1 + k / 23);
    ring += chart.dist(...markToWorld(b, lagoon.x + Math.cos(t) * (RX + 22), lagoon.y + Math.sin(t) * (RY + 22))) < 0 ? 1 : 0;
  }
  const grow = ring < 18 ? { x: lagoon.x, y: lagoon.y - RY * 0.35, rx: RX + 44, ry: RY + 36 } : null;
  const mouthTo = grow ? grow.y + grow.ry + 8 : 14;
  const dist = (x, y) => {
    // the land added to the chart's: its shallows reach only a little way, so they're gone well inside the box
    let add = grow ? ell(grow, x, y) + wob(x, y, 31) * 2 : 1e9;
    for (const e of arms) add = Math.min(add, ell(e, x, y) + wob(x, y, 21));
    for (const p of pads) add = Math.min(add, Math.hypot(x - p.x, y - p.y) - p.r + wob(x, y, 29));
    if (add > 20) add = 20 + (add - 20) * 2.5;
    let d = Math.min(chart.dist(...markToWorld(b, x, y)), add);
    d = Math.max(d, -(ell(lagoon, x, y) + wob(x, y, 25)));
    if (y > lagoon.y && y < mouthTo) d = Math.max(d, mouth - Math.abs(x - lagoon.x) + wob(x, y, 27) * 0.5);   // its way out to sea
    return d;
  };
  // the sea stacks, where they lie from the bay inside, if that's out in the water here
  for (const s of cove.stacks || []) {
    const x = lagoon.x + (s.x - bay.x) * a * 0.6, y = lagoon.y + (s.y - bay.y) * a * 0.6, r = Math.max(4, s.r * a * 0.8);
    if (x - r < MARK.x0 + 12 || x + r > MARK.x0 + MARK.w - 12 || y + r > MARK.y0 + MARK.h - 12) continue;
    if (dist(x, y) > r + 3 && Math.abs(x - lagoon.x) > mouth + r + 2) islets.push({ x, y, r });
  }
  // the buildings, round the lagoon on the side of the bay they stand on inside
  const placed = [];
  const order = Object.entries(layout || {}).sort(([p], [q]) => (p === 'slipway') - (q === 'slipway'));
  for (const [id, pos] of order) {
    const at = cove.placedAt(id, pos), [fw, fd] = FOOT[id];
    const r = Math.max(fw, fd) * HCELL * 0.45;
    const theta = Math.atan2((at.y / HCELL - bay.y) / bay.ry, (at.x / HCELL - bay.x) / bay.rx);
    const fits = (x, y) => (id === 'slipway' ? dist(x, y) > -2 && dist(x, y) < 6 : dist(x, y) < -r * 0.7 && dist(x + r * 0.7, y) < 0 && dist(x - r * 0.7, y) < 0 && dist(x, y + r * 0.7) < 0 && dist(x, y - r * 0.7) < 0)
      && x - r > MARK.x0 && x + r < MARK.x0 + MARK.w && y - r > MARK.y0
      && placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 2);
    const clear = (x, y) => x - r > MARK.x0 && x + r < MARK.x0 + MARK.w && y - r > MARK.y0 && y + r < 0
      && ell(lagoon, x, y) > r + 2 && placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 2);
    let spot = null;
    // round from where it stands inside, either way in turn, then a ring further out;
    // on a cay with no room, on ground made for it (as the inside has more land than the chart)
    for (const ok of [fits, clear]) {
      for (let k = 0; k < 120 && !spot; k++) {
        const turn = (k % 30 + 1) >> 1, t = theta + (k % 2 ? turn : -turn) * 0.13;
        const out = id === 'slipway' ? 0 : 5 + r + Math.floor(k / 30) * 10;
        const x = lagoon.x + Math.cos(t) * (RX + out), y = lagoon.y + Math.sin(t) * (RY + out);
        if (id === 'slipway' ? ok === fits && fits(x, y) || ok === clear && k === 0 : ok(x, y)) spot = { x, y };
      }
      if (spot && ok === clear && id !== 'slipway') pads.push({ x: spot.x, y: spot.y, r: r + 6 });
      if (spot) break;
    }
    if (spot) placed.push({ id, x: spot.x, y: spot.y, heading: at.heading, r });
  }
  return { lagoon, arms, islets, placed, dist };
}

/**
 * Make a cove's inside from the chart. b: { id, jx, jy, heading } (the shore
 * point and which way the sea lies), as both server and browser know them.
 */
function makeCove(chart, b) {
  const jx = Math.round(b.jx * 10) / 10, jy = Math.round(b.jy * 10) / 10, heading = Math.round(b.heading * 1000) / 1000;
  const seed = seedOf(b.id), R = rng(seed), S = seed % 997;
  const N = GW * GH, lv = new Uint8Array(N);

  // the land, from the chart: as close up as shows a fair amount of it (a small island whole)
  // (x, y) may lie off the grid: the land carries on past its edges
  const chartLand = (s, x, y) => {
    const [wx, wy] = coveToWorld(jx, jy, heading, (x + 0.5 - AX) * HCELL * s, (y + 0.5 - AY) * HCELL * s);
    const n = (vnoise(x * 0.17, y * 0.17, S + 1) - 0.5) * 18 + (vnoise(x * 0.5, y * 0.5, S + 2) - 0.5) * 6;
    return chart.dist(wx, wy) + n * s < 0 ? 1 : 0;
  };
  const landAt = (s) => {
    const m = new Uint8Array(N);
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) m[y * GW + x] = chartLand(s, x, y);
    return m;
  };
  const inner = (i) => { const x = i % GW, y = (i / GW) | 0; return x >= MARGIN && y >= MARGIN && x < GW - MARGIN && y < GH - MARGIN; };
  const share = (m) => { let n = 0, t = 0; for (let i = 0; i < N; i++) if (inner(i)) { t++; n += m[i]; } return n / t; };
  let land = null, scale = 2.6;
  for (const s of [2.6, 1.9, 1.4, 1.0, 0.75]) {
    land = landAt(s); scale = s;
    if (share(land) >= 0.3) break;
  }
  // a cay too small to build on even close up: the land round the cove is a little more than the chart shows
  for (let grow = 0; grow < 8 && share(land) < 0.36; grow++) {
    const ex = 22 + grow * 4, ey = 14 + grow * 2.5;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const dx = (x + 0.5 - AX) / ex, dy = (y + 0.5 - (AY - ey * 0.8)) / ey;
      if (dx * dx + dy * dy <= 1 + (vnoise(x * 0.12, y * 0.12, S + 9) - 0.5) * 0.9) land[y * GW + x] = 1;
    }
  }

  // the bay she lies in, cut into the shore, with an arm of land either side of its mouth
  const rx = 11 + Math.floor(R() * 5), ry = 7 + Math.floor(R() * 3);
  const bx = AX + Math.round((R() - 0.5) * 6), by = AY - Math.round(ry * 0.85);
  const inEll = (x, y, cx, cy, ex, ey, k) => {
    const dx = (x + 0.5 - cx) / ex, dy = (y + 0.5 - cy) / ey;
    return dx * dx + dy * dy <= 1 + (vnoise(x * 0.3, y * 0.3, k) - 0.5) * 0.5;
  };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x;
    for (const side of [-1, 1]) if (inEll(x, y, bx + side * rx * 0.8, by + ry * 0.85, rx * 0.55, ry * 0.75, S + 3 + side)) land[i] = 1;
    if (inEll(x, y, bx, by, rx, ry, S + 5)) land[i] = 0;
  }

  // a way out: if the bay doesn't reach the open sea through water wide enough
  // for a ship, a channel winds out from it, seaward, until it does
  const CLEAR = 3;   // cells of water all round, for a ship to pass
  const clear = (x, y, m = land) => {
    for (let j = -CLEAR; j <= CLEAR; j++) for (let i = -CLEAR; i <= CLEAR; i++) {
      const u = x + i, v = y + j;
      if (u >= 0 && v >= 0 && u < GW && v < GH && m[v * GW + u]) return false;
    }
    return true;
  };
  const chanX = (y) => bx + Math.round((vnoise(y * 0.08, 3.7, S + 12) - 0.5) * 10 * Math.min(1, (y - by) / 12));
  const reaches = (m = land) => {
    const seen = new Uint8Array(N), q = [];
    for (let x = 0; x < GW; x++) for (const y of [0, GH - 1]) if (clear(x, y, m)) { seen[y * GW + x] = 1; q.push(x, y); }
    for (let y = 0; y < GH; y++) for (const x of [0, GW - 1]) if (!seen[y * GW + x] && clear(x, y, m)) { seen[y * GW + x] = 1; q.push(x, y); }
    for (let k = 0; k < q.length; k += 2) {
      const x = q[k], y = q[k + 1];
      for (const [dx, dy] of N4) {
        const u = x + dx, v = y + dy, j = v * GW + u;
        if (u < 0 || v < 0 || u >= GW || v >= GH || seen[j] || !clear(u, v, m)) continue;
        seen[j] = 1; q.push(u, v);
      }
    }
    return seen;
  };
  let open = reaches();
  if (!open[by * GW + bx]) {
    for (let y = by; y < GH; y++) {
      const cx = chanX(y), half = CLEAR + 1 + Math.round(vnoise(y * 0.2, 1.3, S + 13) * 2);
      for (let x = cx - half; x <= cx + half; x++) if (x >= 0 && x < GW) land[y * GW + x] = 0;
      // stop once the channel has come out into water that is open already
      if (y > by + ry && open[y * GW + cx]) break;
    }
    open = reaches();
  }

  // the land climbs away from the water in terraces, some coves hillier than others
  const hilly = 0.75 + R() * 0.6;
  const wd = bfs((i) => !land[i], (i) => land[i]);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x;
    if (!land[i]) continue;
    // rising quickly behind the beach, then rolling hills and valleys inland
    const h = 3.9 * hilly * (1 - Math.exp(-Math.max(0, wd[i] - 3) / 12)) + (vnoise(x * 0.07, y * 0.07, S + 6) - 0.5) * 2.6 * Math.min(1, wd[i] / 6)
      + (vnoise(x * 0.2, y * 0.2, S + 7) - 0.5) * 0.8;
    let l = 1 + Math.floor(Math.max(0, h - 0.35));
    // towards the edge of the grid it comes down: to a beach where the chart has sea
    // beyond, and to low ground where the land goes on (a big island's shore runs off the edges)
    const ex = Math.min(x, GW - 1 - x), ey = Math.min(y, GH - 1 - y);
    const beyond = ex < ey ? chartLand(scale, x < GW / 2 ? -3 : GW + 2, y) : chartLand(scale, x, y < GH / 2 ? -3 : GH + 2);
    const e = Math.min(ex, ey) + (vnoise(x * 0.15, y * 0.15, S + 10) - 0.5) * 5;
    if (beyond) l = Math.min(l, 1 + Math.floor(Math.max(0, e - 3) / 3), 5);
    else {
      if (e < 2) { lv[i] = 0; continue; }
      l = Math.min(l, 1 + Math.floor((e - 2) / 2.5), 5);
    }
    lv[i] = l;
  }

  // a level yard above the bay, cut into the slope if need be, so there is always room to build
  const yx = bx, yy = by - ry - 9;
  const yl = Math.max(1, Math.min(3, lv[yy * GW + yx] || 1));
  for (let y = yy - 10; y <= yy + 10; y++) for (let x = yx - 19; x <= yx + 19; x++) {
    if (x < MARGIN || y < MARGIN || x >= GW - MARGIN || y >= GH - MARGIN) continue;
    const dx = (x + 0.5 - yx) / 18, dy = (y + 0.5 - yy) / 9;
    if (dx * dx + dy * dy <= 1 + (vnoise(x * 0.3, y * 0.3, S + 11) - 0.5) * 0.3 && !inEll(x, y, bx, by, rx + 1, ry + 1, S + 5)) lv[y * GW + x] = yl;
  }

  // sea stacks offshore, some with a bridge out to them
  const sea = bfs((i) => lv[i] > 0, (i) => lv[i] === 0);
  const stacks = [];
  for (let k = 0, want = Math.floor(R() * 4.2); k < 300 && stacks.length < want; k++) {
    const x = MARGIN + Math.floor(R() * (GW - 2 * MARGIN)), y = MARGIN + Math.floor(R() * (GH - 2 * MARGIN));
    const r = 2.5 + R() * 3;
    if (sea[y * GW + x] < r + 4 || inEll(x, y, bx, by, rx + 6, ry + 6, 0) || (y > by && Math.abs(x - chanX(y)) < r + 10) || stacks.some((s) => Math.hypot(s.x - x, s.y - y) < s.r + r + 6)) continue;
    stacks.push({ x, y, r, l: 2 + Math.floor(R() * 3) });
  }
  // a stack goes up only if the bay still has its way out to sea afterwards
  for (let k = 0; k < stacks.length; k++) {
    const s = stacks[k], next = lv.slice();
    for (let y = Math.floor(s.y - s.r - 2); y <= s.y + s.r + 2; y++) for (let x = Math.floor(s.x - s.r - 2); x <= s.x + s.r + 2; x++) {
      if (x < 2 || y < 2 || x >= GW - 2 || y >= GH - 2) continue;
      const d = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y) / s.r + (vnoise(x * 0.4, y * 0.4, S + 8) - 0.5) * 0.4;
      if (d <= 1) next[y * GW + x] = d < 0.55 ? s.l : Math.max(1, s.l - 1);
    }
    if (open[by * GW + bx] && !reaches(next)[by * GW + bx]) { stacks.splice(k--, 1); continue; }
    lv.set(next);
  }

  // tidy away lone specks so the terraces read as shapes
  for (let pass = 0; pass < 2; pass++) {
    const prev = lv.slice();
    for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
      const counts = new Map();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const v = prev[(y + dy) * GW + x + dx];
        counts.set(v, (counts.get(v) || 0) + 1);
      }
      const me = prev[y * GW + x];
      if ((counts.get(me) || 0) <= 2) {
        let best = me, bc = -1;
        for (const [v, c] of counts) if (c > bc) { best = v; bc = c; }
        lv[y * GW + x] = best;
      }
    }
  }
  // tidying can narrow the way out again: if it has, cut the channel through for good
  if (!reaches(lv)[by * GW + bx]) {
    const now = reaches(lv);
    for (let y = by; y < GH; y++) {
      const cx = chanX(y), half = CLEAR + 1;
      for (let x = cx - half; x <= cx + half; x++) if (x >= 0 && x < GW) lv[y * GW + x] = 0;
      if (y > by + ry && now[y * GW + cx]) break;
    }
  }
  const levelAt = (cx, cy) => (cx < 0 || cy < 0 || cx >= GW || cy >= GH ? 0 : lv[cy * GW + cx]);

  // rope bridges from stacks to the nearest heights, if near enough
  const plateau = (x, y, l) => levelAt(x, y) === l && N4.every(([dx, dy]) => levelAt(x + dx, y + dy) === l);
  const bridges = [];
  for (const s of stacks) {
    let best = null;
    for (let y = MARGIN; y < GH - MARGIN; y++) for (let x = MARGIN; x < GW - MARGIN; x++) {
      const l = levelAt(x, y), d = Math.hypot(x - s.x, y - s.y);
      if (l < 2 || d < s.r + 3 || d >= 26 || !plateau(x, y, l)) continue;
      if (!best || d < best.d) best = { x, y, d };
    }
    if (!best) continue;
    // the stack's end: its top, on the side facing the far end
    const ux = (best.x - s.x) / best.d, uy = (best.y - s.y) / best.d;
    let ex = Math.round(s.x), ey = Math.round(s.y);
    for (let t = 0; t < s.r; t += 0.5) {
      const x = Math.round(s.x + ux * t), y = Math.round(s.y + uy * t);
      if (plateau(x, y, s.l)) { ex = x; ey = y; }
    }
    if (plateau(ex, ey, s.l)) bridges.push([[ex, ey], [best.x, best.y]]);
  }

  // a stream from the heights down into the bay, if the land rises high enough
  let fall = null, top = 0;
  for (let i = 0; i < N; i++) if (inner(i)) top = Math.max(top, lv[i]);
  if (top >= 3) {
    const toBay = bfs((i) => { const x = i % GW, y = (i / GW) | 0; return lv[i] === 0 && inEll(x, y, bx, by, rx, ry, S + 5); }, (i) => lv[i] > 0);
    let start = null;
    for (let y = MARGIN; y < GH - MARGIN; y++) for (let x = MARGIN; x < GW - MARGIN; x++) {
      const i = y * GW + x;
      if (lv[i] === top && toBay[i] < 1e9 && (!start || toBay[i] < toBay[start[1] * GW + start[0]])) start = [x, y];
    }
    if (start) {
      const path = [start];
      let [x, y] = start;
      for (let k = 0; k < 200 && lv[y * GW + x] > 0; k++) {
        let nx = x, ny = y, bd = toBay[y * GW + x];
        for (const [dx, dy] of N4) {
          const j = (y + dy) * GW + x + dx;
          if (lv[j] === 0 && bd <= 1) { nx = x + dx; ny = y + dy; bd = -1; } else if (toBay[j] < bd) { bd = toBay[j]; nx = x + dx; ny = y + dy; }
        }
        if (nx === x && ny === y) break;
        x = nx; y = ny;
        path.push([x, y]);
      }
      if (path.length > 4) fall = path;
    }
  }

  // cells nothing may be built on: the stream, and the ends of the bridges
  const reserved = new Uint8Array(N);
  const mark = (cx, cy, r) => { for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (x >= 0 && y >= 0 && x < GW && y < GH) reserved[y * GW + x] = 1; };
  for (const [x, y] of fall || []) mark(x, y, 2);
  for (const [a, c] of bridges) { mark(a[0], a[1], 2); mark(c[0], c[1], 2); }

  // nowhere for a careening beach (the bay ringed by high ground)? cut a slip at the head of the bay
  const probe = new Cove({ levels: lv, reserved, flat: new Uint8Array(N), ground: new Uint8Array(N), bay: { x: bx, y: by } });
  let slip = probe.findSpot({}, 'slipway', bx - rx - 2, by);
  if (!slip) {
    const y0 = by - ry - 4;
    const x0 = [bx - 2, bx - 9, bx + 5].find((x) => { for (let y = y0; y < y0 + 9; y++) for (let i = x; i < x + 5; i++) if (reserved[y * GW + i]) return false; return true; }) ?? bx - 2;
    for (let y = y0 - 1; y < y0 + 9; y++) for (let x = x0 - 1; x < x0 + 6; x++) {
      const i = y * GW + x;
      reserved[i] = 0;
      lv[i] = y >= y0 + 5 && x >= x0 && x < x0 + 5 ? 0 : 1;
    }
    slip = { x: x0 + FOOT.slipway[0] / 2, y: y0 + FOOT.slipway[1] / 2, a: 0 };
  }

  // cells a building may stand on: land with the same level all round it (so not on a
  // terrace's lip or foot) and, on the beach, two cells back from the water
  const flat = new Uint8Array(N);
  for (let y = MARGIN; y < GH - MARGIN; y++) for (let x = MARGIN; x < GW - MARGIN; x++) {
    const l = levelAt(x, y);
    if (l < 1 || reserved[y * GW + x]) continue;
    let ok = true;
    const r = l === 1 ? 2 : 1;
    for (let j = -r; j <= r && ok; j++) for (let i = -r; i <= r && ok; i++) {
      const m = levelAt(x + i, y + j);
      if (Math.abs(i) <= 1 && Math.abs(j) <= 1 ? m !== l : m === 0) ok = false;
    }
    flat[y * GW + x] = ok ? 1 : 0;
  }
  // cells a building may stand on: any land off the stream, the bridges and the stacks, clear of
  // the water (two cells on the beach, one higher up). The woods at the terraces' lips and feet
  // count: the trees come down and the ground is levelled under a building. A building still
  // stands on one level (canPlace).
  const ground = new Uint8Array(N);
  for (let y = MARGIN; y < GH - MARGIN; y++) for (let x = MARGIN; x < GW - MARGIN; x++) {
    const l = levelAt(x, y);
    if (l < 1 || reserved[y * GW + x]) continue;
    let ok = true;
    const r = l === 1 ? 2 : 1;
    for (let j = -r; j <= r && ok; j++) for (let i = -r; i <= r && ok; i++) if (levelAt(x + i, y + j) === 0) ok = false;
    ground[y * GW + x] = ok ? 1 : 0;
  }

  // the land off the edges of the grid, for the coast the browser draws round it
  const beyond = (x, y) => chartLand(scale, x, y) === 1;
  return new Cove({ id: b.id, seed, levels: lv, flat, ground, reserved, bridges, fall, scale, stacks, bay: { x: bx, y: by, rx, ry }, slip, beyond });
}

/** Footprint turned to rotation r (0-3, quarter turns): [across, deep] on the grid. */
export function footprint(id, r) {
  const [w, d] = FOOT[id];
  return r % 2 ? [d, w] : [w, d];
}

/**
 * Where a building stands: { x, y, a } with x, y its centre in cells (to the
 * half cell) and a the way it is turned, in whole degrees clockwise. Saves
 * from before free turning held { x, y, r }, the top-left cell and quarter
 * turns; those are read as the same place.
 */
export function normPos(id, p) {
  if (!p || !FOOT[id]) return null;
  if (p.a === undefined && p.r !== undefined) {
    const [w, d] = footprint(id, p.r);
    return { x: p.x + w / 2, y: p.y + d / 2, a: (p.r % 4) * 90 };
  }
  return { x: p.x, y: p.y, a: p.a };
}

/** A position the server can trust: the centre to the half cell, the angle a whole number of degrees. */
const goodPos = (p) => p && [p.x, p.y].every((v) => Number.isFinite(v) && Number.isInteger(v * 2)) && Number.isInteger(p.a) && p.a >= 0 && p.a < 360;

/**
 * The cells a building covers, turned to any angle: those whose centres lie
 * inside its footprint. Each comes with where it lies across (u) and along (v)
 * the building, in cells from its centre; +v is the way the building faces.
 */
export function cellsOf(id, pos) {
  const [w, d] = FOOT[id], t = pos.a * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const rx = (Math.abs(c) * w + Math.abs(s) * d) / 2, ry = (Math.abs(s) * w + Math.abs(c) * d) / 2;
  const out = [];
  for (let cy = Math.floor(pos.y - ry); cy <= Math.ceil(pos.y + ry); cy++) {
    for (let cx = Math.floor(pos.x - rx); cx <= Math.ceil(pos.x + rx); cx++) {
      const dx = cx + 0.5 - pos.x, dy = cy + 0.5 - pos.y;
      const u = dx * c + dy * s, v = -dx * s + dy * c;
      if (Math.abs(u) < w / 2 - 1e-6 && Math.abs(v) < d / 2 - 1e-6) out.push([cx, cy, u, v]);
    }
  }
  return out;
}

/** True if the point (cx, cy), in cells, lies on the building's footprint. */
export function covers(id, pos, cx, cy) {
  const [w, d] = FOOT[id], t = pos.a * Math.PI / 180, dx = cx - pos.x, dy = cy - pos.y;
  return Math.abs(dx * Math.cos(t) + dy * Math.sin(t)) < w / 2 && Math.abs(-dx * Math.sin(t) + dy * Math.cos(t)) < d / 2;
}

/** One cove's inside: its levels and what may be built where. */
export class Cove {
  constructor(o) {
    Object.assign(this, o);
    const { x, y } = this.bay;
    /** Where her own ship lies at anchor in the bay, in art px, and which way she faces. */
    this.moor = { x: (x + 0.5) * HCELL, y: (y + 0.5) * HCELL, heading: 0 };
  }

  levelAt(cx, cy) { return cx < 0 || cy < 0 || cx >= GW || cy >= GH ? 0 : this.levels[cy * GW + cx]; }
  /** True if there is land at a cell, on the grid or off it (where the chart's land goes on). */
  landAt(cx, cy) { return cx < 0 || cy < 0 || cx >= GW || cy >= GH ? this.beyond(cx, cy) : this.levels[cy * GW + cx] > 0; }
  /** The level of the ground under an art-px point. */
  levelAtPx(x, y) { return this.levelAt(Math.floor(x / HCELL), Math.floor(y / HCELL)); }

  /** The art-px centre of a placed building, and the heading its art faces. */
  /**
   * The level a building stands at: that of most of the ground under it (the
   * higher, if it is even). The rest is cut down or built up to it.
   */
  standLevel(id, pos) {
    if (id === 'slipway') return 1;
    const n = new Array(LEVEL_Z.length).fill(0);
    for (const [cx, cy] of cellsOf(id, pos)) n[this.levelAt(cx, cy)]++;
    let best = 1;
    for (let l = 1; l < n.length; l++) if (n[l] >= n[best]) best = l;
    return best;
  }

  placedAt(id, pos) {
    const l = this.standLevel(id, pos);
    return { x: pos.x * HCELL, y: pos.y * HCELL, heading: Math.PI / 2 + pos.a * Math.PI / 180, z: LEVEL_Z[l] };
  }

  /**
   * Can building `id` stand at pos { x, y, a } (centre, angle)? Null if so,
   * otherwise the reason. layout: where the others stand; `id` itself is ignored.
   */
  canPlace(layout, id, pos) {
    if (!FOOT[id]) return 'Build what?';
    if (!goodPos(pos)) return 'Where?';
    const cells = cellsOf(id, pos), [, d] = FOOT[id];
    if (!cells.length) return 'Where?';
    const level = this.standLevel(id, pos);
    for (const [cx, cy, , v] of cells) {
      if (cx < MARGIN || cy < MARGIN || cx >= GW - MARGIN || cy >= GH - MARGIN) return 'That’s too far off';
      const k = cy * GW + cx, L = this.levels[k];
      if (id === 'slipway') {
        // the seaward end (the way it faces) runs down into the water, the rest is beach
        if (v > d / 2 - SLIP_WATER) { if (L !== 0 || this.reserved[k]) return 'A slipway has to run down into the water'; }
        else if (L !== 1 || this.reserved[k]) return 'A slipway needs a beach behind it';
        continue;
      }
      if (!this.ground[k]) return L === 0 ? 'That’s in the water' : this.reserved[k] ? 'Something is already there' : 'Too near the water';
      if (Math.abs(L - level) > 1) return 'Too steep there';   // one terrace up or down is cut or built up
    }
    const mine = new Set(cells.map(([x, y]) => y * GW + x));
    for (const [other, p] of Object.entries(layout || {})) {
      if (other === id || !p || !FOOT[other]) continue;
      for (const [x, y] of cellsOf(other, normPos(other, p))) if (mine.has(y * GW + x)) return `That’s where the ${BUILDING[other].name.toLowerCase()} stands`;
    }
    return null;
  }

  /** The nearest place building `id` fits to cell (px, py), or null. */
  findSpot(layout, id, px, py) {
    for (let rad = 0; rad < Math.max(GW, GH); rad++) {
      for (let j = -rad; j <= rad; j++) for (let i = -rad; i <= rad; i++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== rad) continue;
        for (const r of [0, 1, 2, 3]) {
          const [w, d] = footprint(id, r);
          const pos = { x: px + i + w / 2, y: py + j + d / 2, a: r * 90 };
          if (!this.canPlace(layout, id, pos)) return pos;
        }
      }
    }
    return null;
  }

  /**
   * A layout as saved, made safe: every building that exists (at its level,
   * or because work on it has begun) gets a valid place, and nothing else
   * does. New ones go round the bay.
   */
  cleanLayout(saved, lv, building) {
    const out = {};
    const want = Object.keys(FOOT).filter((id) => (lv[id] || 0) > 0 || !BUILDING[id].levels[0].none || building === id);
    for (const id of want) {
      const p = normPos(id, saved?.[id]);
      if (p && !this.canPlace(out, id, p)) out[id] = p;
    }
    const { x, y, rx, ry } = this.bay;
    const near = {
      warehouse: [x + rx * 0.3, y - ry - 6], strongroom: [x - rx * 0.4, y - ry - 7], battery: [x + rx + 3, y + ry * 0.6],
      palisade: [x, y - ry - 13], slipway: [x - rx - 2, y],
    };
    for (const id of want) {
      if (out[id]) continue;
      // the careening beach's spot is kept for it until it is built (some coves have only the one)
      const keep = !out.slipway && id !== 'slipway' && this.slip ? { ...out, slipway: this.slip } : out;
      const spot = id === 'slipway' && this.slip && !this.canPlace(out, id, this.slip) ? this.slip : this.findSpot(keep, id, Math.round(near[id][0]), Math.round(near[id][1]));
      if (spot) out[id] = spot;
    }
    return out;
  }
}

const cache = new Map();
/** A cove's inside, made once and kept. b: { id, jx, jy, heading }, as the server and the browser both know them. */
export function coveFor(chart, b) {
  const key = `${b.id}:${Math.round(b.jx * 10)}:${Math.round(b.jy * 10)}:${Math.round(b.heading * 1000)}`;
  let c = cache.get(key);
  if (!c) {
    c = makeCove(chart, b);
    cache.set(key, c);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
  }
  return c;
}
