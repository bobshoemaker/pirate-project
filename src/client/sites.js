/**
 * How a voyage's forts, villages and hamlets are laid out, piece by piece.
 *
 * Nothing ashore is one block. A castle is towers at the corners of a ring
 * that keeps to the lie of the land, lengths of wall between them, a gate to
 * seaward, a keep and its yard; a fort is ramparts between bastions; an
 * outpost a stockade round a lookout; a village is houses along a street that
 * runs up from the beach to a square. Each piece is its own sprite stack
 * (tools/build_assets.py, "What stands ashore"), set down at the height of the
 * ground under it (src/client/coast.js, groundHeight), so walls step up a
 * hillside and a house on a slope shows more footing on its downhill side.
 * The layout comes from the site's seed, so everyone sees the same place, and
 * no two places are alike.
 *
 * Only what things look like: the sim knows a site as a point and a radius.
 * No DOM here, so it can be tested in Node.
 */

export const FOOT = 5;              // art px of footing under a piece's floor (FOOT / PR in tools/build_assets.py)
export const HOUSE_KINDS = 5;       // house shapes in each style, the last the big one (HOUSE_KINDS there)
const TAU = Math.PI * 2;

// What each piece covers on the ground, in art px: [across, along, footing]. Along is the way it faces.
const SIZE = {
  wall: [10, 5], rampart: [10, 8], tower: [12, 12], bastion: [15, 15], gate: [18, 8], keep_0: [18, 18], keep_1: [27, 13],
  barrack: [16, 8], watch: [9, 9], stockade: [10, 2], stockgate: [10, 2], tent: [7, 9, 2], house: [13, 10],
  hut: [11, 11, 3], fire: [6, 6, 3], canoe: [4, 12, 3], well: [5, 5, 3], stall: [9, 7, 3], boat: [5, 11, 3], racks: [10, 5, 3], stack: [10, 7, 3], crates: [7, 6, 3], plot: [12, 9, 3],
};

/** The streets of a village or town, in its own frame (u toward the sea, v across), as shares of its radius: [u0, v0, u1, v1]. */
export const STREETS = {
  village: [[0, 0, 1.3, 0], [0, -0.7, 0, 0.7]],
  town: [[-0.8, 0, 1.3, 0], [0, -0.85, 0, 0.85], [-0.45, -0.6, -0.45, 0.6]],
};
export const SQUARE = { village: 6.5, town: 10 };    // the open ground where the streets meet, art px across its half

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * Where a piece sits: the lowest and highest ground under it, the height of
 * its floor, and how much of its footing the renderer is to leave out (a
 * stack's lift and sunk: the slices below the lowest ground are not drawn).
 */
export function seat(ground, x, y, heading, w, l, foot = FOOT) {
  const fx = Math.cos(heading), fy = Math.sin(heading);
  let lo = Infinity, hi = -Infinity;
  for (let b = -1; b <= 1; b++) {
    for (let a = -1; a <= 1; a++) {
      const g = ground(x - fy * a * w / 2 + fx * b * l / 2, y + fx * a * w / 2 + fy * b * l / 2);
      if (g < lo) lo = g;
      if (g > hi) hi = g;
    }
  }
  const floor = Math.min(hi, lo + foot);
  return { lift: lo, sunk: foot - (floor - lo), floor, fall: hi - lo };
}

/**
 * A site's pieces: [{ name, x, y, heading, lift, sunk, floor, foot }], and for a
 * village or town where its houses stand (homes: [[x, y, floor]]).
 * q: the site (kind, fx, fy, heading toward the sea, radius, seed, walls, houses);
 * env: { ground(x, y), drawn(x, y) (negative ashore) }; state: { ruin, sacked }.
 */
export function siteLayout(q, env, state = {}) {
  const rnd = seeded((q.seed >>> 0) * 2 + 1), list = [], homes = [];
  const L = { q, env, rnd, list, homes, ruin: !!state.ruin, sacked: !!state.sacked, sea: q.heading };
  if (q.kind === 'castle') castle(L);
  else if (q.kind === 'fort') fort(L);
  else if (q.kind === 'outpost') outpost(L);
  else if (q.kind === 'tribe') camp(L);
  else settlement(L, q.kind === 'town');
  return { list, homes };
}

/** Set a piece down. kind picks its footprint; wreck: its ruin, of which there are n to choose from. */
function put(L, name, kind, x, y, heading, wreck = false, n = 1) {
  const [w, l, foot = FOOT] = SIZE[kind];
  const s = seat(L.env.ground, x, y, heading, w, l, foot);
  const full = wreck ? `${name}_ruin${n > 1 ? Math.floor(Math.abs(x * 7 + y * 13)) % n : ''}` : name;
  const p = { name: full, x, y, heading, lift: s.lift, sunk: s.sunk, floor: s.floor, foot };
  L.list.push(p);
  return p;
}

/**
 * The corners of a fortification: n of them round the site, the seaward side
 * between the last and the first, each at the distance (rMin to rMax) where
 * the ground is nearest the height of the middle, so the ring keeps to the
 * contour instead of cutting across it, and always on dry land.
 */
function corners(L, n, rMin, rMax) {
  const { q, env, rnd } = L, g0 = env.ground(q.fx, q.fy), out = [];
  for (let i = 0; i < n; i++) {
    const a = L.sea + (i + 0.5) * TAU / n + (rnd() - 0.5) * 0.5 * TAU / n / 2;
    let best = null, bs = Infinity;
    for (let k = 0; k <= 5; k++) {
      const r = rMin + (rMax - rMin) * k / 5, x = q.fx + Math.cos(a) * r, y = q.fy + Math.sin(a) * r;
      if (env.drawn(x, y) > -5) continue;
      const score = Math.abs(env.ground(x, y) - g0) + (rMax - r) * 0.06 + rnd() * 0.9;
      if (score < bs) { bs = score; best = { x, y, a, r }; }
    }
    for (let r = rMin; !best && r > 2; r -= 3) {      // a narrow point: come in until it is dry
      const x = q.fx + Math.cos(a) * r, y = q.fy + Math.sin(a) * r;
      if (env.drawn(x, y) <= -5) best = { x, y, a, r };
    }
    out.push(best || { x: q.fx, y: q.fy, a, r: 0 });
  }
  return out;
}

/** Lengths of wall from A to B, stopping short of each end (where a tower or a gate stands), facing away from the middle. */
function wallRun(L, A, B, trimA, trimB, name) {
  const { q } = L, len = Math.hypot(B.x - A.x, B.y - A.y), run = len - trimA - trimB;
  if (run <= 1.5) return;
  const ux = (B.x - A.x) / len, uy = (B.y - A.y) / len;
  let nx = -uy, ny = ux;
  if ((A.x + B.x - 2 * q.fx) * nx + (A.y + B.y - 2 * q.fy) * ny < 0) { nx = -nx; ny = -ny; }
  const n = Math.max(1, Math.ceil(run / 8.4)), heading = Math.atan2(ny, nx);
  for (let i = 0; i < n; i++) {
    const t = trimA + (i + 0.5) * run / n;
    name(i, n, nx, ny, A.x + ux * t, A.y + uy * t, heading);
  }
}

function castle(L) {
  const { q, rnd, ruin } = L, S = q.walls, R = q.radius;
  const n = 5 + Math.floor(rnd() * 3), v = corners(L, n, R * 0.66, R * 0.9);
  const towers = Math.floor(rnd() * 3);                // all round, all square, or turn about
  const sx = Math.cos(L.sea), sy = Math.sin(L.sea);
  for (let i = 0; i < n; i++) {
    const A = v[i], B = v[(i + 1) % n], gate = i === n - 1;
    const wall = (j, m, nx, ny, x, y, h) => put(L, `poi_wall_${S}`, 'wall', x, y, h, ruin, 2);
    if (gate) {
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, half = Math.hypot(B.x - A.x, B.y - A.y) / 2;
      wallRun(L, A, { x: mx, y: my }, 5, 8, wall);
      wallRun(L, { x: mx, y: my }, B, 8, 5, wall);
      if (half > 9) put(L, `poi_gate_${S}`, 'gate', mx, my, Math.atan2(my - q.fy, mx - q.fx), ruin);
    } else wallRun(L, A, B, 5, 5, wall);
    const k = towers === 2 ? i % 2 : towers;
    put(L, `poi_tower_${S}_${k}`, 'tower', A.x, A.y, A.a, ruin);
  }
  // the keep stands back from the gate, its door toward it; barracks and tents in the yard behind
  const keep = rnd() < 0.55 ? 0 : 1, back = R * (0.08 + rnd() * 0.1), side = (rnd() - 0.5) * R * 0.2;
  const kx = q.fx - sx * back - sy * side, ky = q.fy - sy * back + sx * side;
  put(L, `poi_keep_${S}_${keep}`, `keep_${keep}`, kx, ky, L.sea + (rnd() - 0.5) * 0.3, ruin);
  yard(L, [[kx, ky, 17]], R * 0.3, R * 0.52, 1 + Math.floor(rnd() * 2), 2 + Math.floor(rnd() * 3));
}

function fort(L) {
  const { q, rnd, ruin } = L, S = q.walls, R = q.radius;
  const n = rnd() < 0.5 ? 4 : 5, v = corners(L, n, R * 0.7, R * 0.9);
  const sx = Math.cos(L.sea), sy = Math.sin(L.sea);
  for (let i = 0; i < n; i++) {
    const A = v[i], B = v[(i + 1) % n], gate = i === n - 1;
    const wall = (j, m, nx, ny, x, y, h) => {
      const seaward = nx * sx + ny * sy > 0.15, gun = !ruin && (seaward ? (j + i) % 2 === 0 : (j + i) % 3 === 1);
      put(L, `poi_rampart_${S}${gun ? '_gun' : ''}`, 'rampart', x, y, h, ruin, 2);
    };
    if (gate) {
      const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, half = Math.hypot(B.x - A.x, B.y - A.y) / 2;
      if (half > 15) {
        wallRun(L, A, { x: mx, y: my }, 6, 8, wall);
        wallRun(L, { x: mx, y: my }, B, 8, 6, wall);
        put(L, `poi_gate_${S}`, 'gate', mx, my, Math.atan2(my - q.fy, mx - q.fx), ruin);
      } else wallRun(L, A, B, 6, 6, wall);
    } else wallRun(L, A, B, 6, 6, wall);
    put(L, `poi_bastion_${S}`, 'bastion', A.x, A.y, A.a, ruin);
  }
  const bx = q.fx - sx * R * 0.12, by = q.fy - sy * R * 0.12;
  put(L, `poi_barrack_${S}`, 'barrack', bx, by, L.sea + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.2, ruin);
  yard(L, [[bx, by, 11]], R * 0.18, R * 0.36, 0, 1 + Math.floor(rnd() * 3));
}

function outpost(L) {
  const { q, rnd, ruin } = L, S = q.walls, R = q.radius;
  const sx = Math.cos(L.sea), sy = Math.sin(L.sea);
  const stone = S !== 'laterite' && rnd() < 0.4;        // a small redoubt of stone, or a stockade of logs
  if (stone) {
    const v = corners(L, 4, R * 0.66, R * 0.84);
    for (let i = 0; i < 4; i++) {
      wallRun(L, v[i], v[(i + 1) % 4], 1, 1, (j, m, nx, ny, x, y, h) =>
        put(L, `poi_rampart_${S}${!ruin && nx * sx + ny * sy > 0.15 && j % 2 === 0 ? '_gun' : ''}`, 'rampart', x, y, h, ruin, 2));
    }
  } else {
    const n = 6 + Math.floor(rnd() * 3), v = corners(L, n, R * 0.7, R * 0.92);
    for (let i = 0; i < n; i++) {
      const A = v[i], B = v[(i + 1) % n];
      if (i === n - 1) {
        const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2, half = Math.hypot(B.x - A.x, B.y - A.y) / 2;
        const pale = (j, m, nx, ny, x, y, h) => put(L, 'poi_stockade', 'stockade', x, y, h, ruin, 2);
        wallRun(L, A, { x: mx, y: my }, 0, 5, pale);
        wallRun(L, { x: mx, y: my }, B, 5, 0, pale);
        if (half > 5) put(L, 'poi_stockgate', 'stockgate', mx, my, Math.atan2(my - q.fy, mx - q.fx), ruin);
      } else wallRun(L, A, B, 0, 0, (j, m, nx, ny, x, y, h) => put(L, 'poi_stockade', 'stockade', x, y, h, ruin, 2));
    }
  }
  const k = S === 'laterite' ? (rnd() < 0.8 ? 1 : 0) : (rnd() < 0.75 ? 0 : 1);
  const wx = q.fx - sx * 2 + (rnd() - 0.5) * 4, wy = q.fy - sy * 2 + (rnd() - 0.5) * 4;
  put(L, `poi_watch_${S}_${k}`, 'watch', wx, wy, L.sea + (rnd() - 0.5) * 0.5, ruin);
  yard(L, [[wx, wy, 8]], R * 0.22, R * 0.4, 0, 1 + Math.floor(rnd() * 2), true);
}

/** What stands about a yard: barracks along the back, tents, a pile of stores; keeping clear of what is there already. */
function yard(L, taken, r0, r1, barracks, tents, stores = false) {
  const { q, rnd, ruin, env } = L, S = q.walls;
  const free = (x, y, d) => env.drawn(x, y) < -5 && taken.every(([tx, ty, tr]) => Math.hypot(tx - x, ty - y) >= tr + d);
  for (let i = 0, tries = 0; i < barracks && tries < 30; tries++) {
    const a = L.sea + Math.PI + (rnd() - 0.5) * 2.6, r = r0 + rnd() * (r1 - r0);
    const x = q.fx + Math.cos(a) * r, y = q.fy + Math.sin(a) * r;
    if (!free(x, y, 9)) continue;
    put(L, `poi_barrack_${S}`, 'barrack', x, y, a + Math.PI + (rnd() - 0.5) * 0.3, ruin);
    taken.push([x, y, 9]);
    i++;
  }
  if (ruin) return;                                    // nobody camps in a ruin
  for (let i = 0, tries = 0; i < tents + (stores ? 1 : 0) && tries < 40; tries++) {
    const a = rnd() * TAU, r = r0 * 0.6 + rnd() * (r1 - r0 * 0.6);
    const x = q.fx + Math.cos(a) * r, y = q.fy + Math.sin(a) * r;
    if (!free(x, y, 5)) continue;
    if (stores && i === tents) put(L, 'poi_crates', 'crates', x, y, rnd() * TAU);
    else put(L, 'poi_tent', 'tent', x, y, L.sea + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.4);
    taken.push([x, y, 5]);
    i++;
  }
}

/** How far a point (in the site's own frame, art px) lies from its nearest street. */
export function streetDist(kind, R, u, v) {
  let d = Infinity;
  for (const [u0, v0, u1, v1] of STREETS[kind] || []) {
    const ax = u0 * R, ay = v0 * R, bx = u1 * R - ax, by = v1 * R - ay;
    const t = Math.max(0, Math.min(1, ((u - ax) * bx + (v - ay) * by) / (bx * bx + by * by)));
    d = Math.min(d, Math.hypot(u - ax - bx * t, v - ay - by * t));
  }
  return d;
}

function settlement(L, town) {
  const { q, env, rnd, sacked } = L, R = q.radius, H = q.houses, kind = town ? 'town' : 'village';
  const sx = Math.cos(L.sea), sy = Math.sin(L.sea), px = -sy, py = sx;
  const at = (u, v) => [q.fx + sx * u + px * v, q.fy + sy * u + py * v];
  const sq = SQUARE[kind], taken = [];
  const free = (x, y, d) => taken.every(([tx, ty, tr]) => Math.hypot(tx - x, ty - y) >= tr + d);
  // the lots: along both sides of every street, a house's depth back from it, its door toward it
  const lots = [];
  for (const [u0, v0, u1, v1] of STREETS[kind]) {
    const len = Math.hypot(u1 - u0, v1 - v0) * R, du = (u1 - u0) * R / len, dv = (v1 - v0) * R / len;
    for (let d = 5 + rnd() * 6; d < len - 3; d += 13.5 + rnd() * 4.5) {
      for (const side of [-1, 1]) {
        const back = 9.5 + rnd() * 2.5;
        const u = u0 * R + du * d - dv * side * back, v = v0 * R + dv * d + du * side * back;
        lots.push({ u, v, face: [dv * side, -du * side], near: Math.hypot(u, v) });
      }
    }
  }
  // the big houses stand nearest the square; the rest are taken in no order, so no two villages fill up alike
  lots.sort((a, b) => a.near - b.near);
  const big = town ? 3 : 1, want = town ? 18 : 7;
  const rest = lots.splice(big + 1);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  lots.push(...rest);
  let last = -1, bigs = 0;
  for (const lot of lots) {
    if (L.homes.length >= want) break;
    const [x, y] = at(lot.u, lot.v);
    if (env.drawn(x, y) > -9 || Math.hypot(lot.u, lot.v) < sq + 7 || !free(x, y, 7)) continue;
    if (streetDist(kind, R, lot.u, lot.v) < 7.5) continue;
    const fu = lot.face[0], fv = lot.face[1];
    const heading = Math.atan2(sy * fu + py * fv, sx * fu + px * fv) + (rnd() - 0.5) * (town ? 0.14 : 0.36);
    const s = seat(env.ground, x, y, heading, ...SIZE.house);
    if (s.fall > FOOT + 2.5) continue;                 // too steep to build on
    let k = bigs < big && lot.near < sq + 26 ? HOUSE_KINDS - 1 : Math.floor(rnd() * (HOUSE_KINDS - 1));
    if (k === last) k = (k + 1) % (HOUSE_KINDS - 1);
    if (k === HOUSE_KINDS - 1) bigs++;
    last = k;
    put(L, `poi_house_${H}_${k}`, 'house', x, y, heading, sacked);
    taken.push([x, y, k === HOUSE_KINDS - 1 ? 9 : 7]);
    L.homes.push([x, y, s.floor]);
    // behind it, away from the street: a garden, a rick, a stack of stores
    if (!sacked && rnd() < 0.55) {
      const bx = x - Math.cos(heading) * 13, by = y - Math.sin(heading) * 13;
      const [bu, bv] = [(bx - q.fx) * sx + (by - q.fy) * sy, (bx - q.fx) * px + (by - q.fy) * py];
      if (env.drawn(bx, by) < -9 && free(bx, by, 6) && streetDist(kind, R, bu, bv) > 7 && seat(env.ground, bx, by, heading, 12, 9, 3).fall < 3) {
        const what = rnd() < 0.6 ? 'plot' : rnd() < 0.5 ? 'stack' : 'crates';
        put(L, `poi_${what}`, what, bx, by, heading + (what === 'plot' ? 0 : rnd() * TAU));
        taken.push([bx, by, 6]);
      }
    }
  }
  if (!L.homes.length) {                               // a rock with no room for a street: one house where the site is
    put(L, `poi_house_${H}_0`, 'house', q.fx, q.fy, L.sea, sacked);
    L.homes.push([q.fx, q.fy, env.ground(q.fx, q.fy)]);
  }
  if (sacked) return;
  // the square: a well, and in a town the market's stalls round it
  put(L, 'poi_well', 'well', ...at(town ? 3 : 0, town ? -3 : 0), L.sea);
  if (town) {
    for (let i = 0; i < 4; i++) {
      const a = L.sea + 0.8 + i * TAU / 4 + (rnd() - 0.5) * 0.4, [x, y] = [q.fx + Math.cos(a) * (sq - 2.5), q.fy + Math.sin(a) * (sq - 2.5)];
      if (rnd() < 0.8 && free(x, y, 3)) put(L, 'poi_stall', 'stall', x, y, a + Math.PI);
    }
  }
  // the shore: boats hauled up above the tide, nets drying, cargo set down by the landing
  for (let i = 0, tries = 0; i < (town ? 5 : 3) && tries < 24; tries++) {
    const v = (rnd() - 0.5) * R * (town ? 1.5 : 1.3);
    if (Math.abs(v) < 5) continue;                     // not across the foot of the street
    let u = 0, hit = null;
    for (; u < R * 1.6; u += 2) { const [x, y] = at(u, v); if (env.drawn(x, y) > -8) { hit = [x, y]; break; } }
    if (!hit || env.drawn(hit[0], hit[1]) > -3 || !free(hit[0], hit[1], 5)) continue;
    const what = i % 3 === 0 ? 'boat' : i % 3 === 1 ? 'racks' : rnd() < 0.5 ? 'boat' : 'crates';
    put(L, `poi_${what}`, what, hit[0], hit[1], what === 'boat' ? L.sea + (rnd() - 0.5) * 0.7 : L.sea + Math.PI / 2 + (rnd() - 0.5) * 0.5);
    taken.push([hit[0], hit[1], 5]);
    i++;
  }
}

/**
 * A tribe's camp: round huts in a ring about a cooking fire in a clearing back from the beach, a drying rack, and
 * dugouts drawn up on the shore below. No streets, no well, no gardens laid out in rows.
 */
function camp(L) {
  const { q, env, rnd } = L, R = q.radius;
  const sx = Math.cos(L.sea), sy = Math.sin(L.sea);
  const taken = [], free = (x, y, d) => taken.every(([tx, ty, tr]) => Math.hypot(tx - x, ty - y) >= tr + d);
  put(L, 'poi_fire', 'fire', q.fx, q.fy, L.sea);
  taken.push([q.fx, q.fy, 5]);
  const want = 4 + Math.floor(rnd() * 3);
  for (let i = 0, tries = 0; L.homes.length < want && tries < 40; tries++, i++) {
    const a = L.sea + Math.PI * 0.35 + (i / want) * TAU * 0.8 + (rnd() - 0.5) * 0.5, r = R * (0.55 + rnd() * 0.4);
    const x = q.fx + Math.cos(a) * r, y = q.fy + Math.sin(a) * r;
    if (env.drawn(x, y) > -8 || !free(x, y, 9)) continue;
    const heading = Math.atan2(q.fy - y, q.fx - x);                 // doorways toward the fire
    const st = seat(env.ground, x, y, heading, ...SIZE.hut);
    if (st.fall > FOOT + 2) continue;
    put(L, 'poi_hut', 'hut', x, y, heading);
    taken.push([x, y, 7]);
    L.homes.push([x, y, st.floor]);
  }
  if (!L.homes.length) { put(L, 'poi_hut', 'hut', q.fx + sx * 6, q.fy + sy * 6, L.sea); L.homes.push([q.fx, q.fy, env.ground(q.fx, q.fy)]); }
  for (let n = 0, tries = 0; n < 1 && tries < 12; tries++) {
    const a = rnd() * TAU, r = R * (0.3 + rnd() * 0.5), x = q.fx + Math.cos(a) * r, y = q.fy + Math.sin(a) * r;
    if (env.drawn(x, y) > -8 || !free(x, y, 5) || seat(env.ground, x, y, a, 10, 5, 3).fall > 3) continue;
    put(L, 'poi_racks', 'racks', x, y, a);
    taken.push([x, y, 5]);
    n++;
  }
  // the dugouts, above the tide line
  const px = -sy, py = sx;
  for (let i = 0, tries = 0; i < 2 && tries < 16; tries++) {
    const v = (rnd() - 0.5) * R * 1.2;
    let hit = null;
    for (let u = 0; u < R * 1.8; u += 2) { const x = q.fx + sx * u + px * v, y = q.fy + sy * u + py * v; if (env.drawn(x, y) > -7) { hit = [x, y]; break; } }
    if (!hit || env.drawn(hit[0], hit[1]) > -2 || !free(hit[0], hit[1], 4)) continue;
    put(L, 'poi_canoe', 'canoe', hit[0], hit[1], L.sea + (rnd() - 0.5) * 0.6);
    taken.push([hit[0], hit[1], 4]);
    i++;
  }
}

/**
 * A hamlet inland (src/client/poi.js, placeHamlets) as pieces: its houses
 * where they were found room, each on its own ground, with a well, a garden
 * or a rick among them; or the old watchtower, fallen in.
 */
export function hamletLayout(h, env) {
  const rnd = seeded([...h.id].reduce((s, c) => (Math.imul(s, 31) + c.charCodeAt(0)) >>> 0, 7));
  const L = { q: { fx: h.x, fy: h.y }, env, rnd, list: [], homes: [], sea: h.heading };
  if (h.kind === 'ruin') put(L, `poi_watch_${h.walls}_0`, 'watch', h.x, h.y, h.heading, true);
  let i = 0;
  for (const [x, y, , big] of h.houses) {
    const heading = h.heading + ((i * 0.37) % 0.6) - 0.3 + (i % 2 ? Math.PI / 2 : 0);
    const k = big ? HOUSE_KINDS - 1 : (Math.floor(rnd() * (HOUSE_KINDS - 1)) + i) % (HOUSE_KINDS - 1);
    put(L, `poi_house_${h.style}_${k}`, 'house', x, y, heading, h.kind === 'ruin');
    i++;
  }
  if (h.kind === 'ruin') return L.list;
  const taken = h.houses.map(([x, y]) => [x, y, 8]);
  const things = h.kind === 'hamlet' ? ['well', 'plot', 'stack'] : ['plot', 'stack', 'plot'];
  for (let n = 0, tries = 0; n < things.length && tries < 30; tries++) {
    const a = rnd() * TAU, r = 6 + rnd() * h.r * 0.8, x = h.x + Math.cos(a) * r, y = h.y + Math.sin(a) * r;
    if (taken.some(([tx, ty, tr]) => Math.hypot(tx - x, ty - y) < tr + 6)) continue;
    if (seat(env.ground, x, y, h.heading, 12, 9, 3).fall > 3) continue;
    put(L, `poi_${things[n]}`, things[n], x, y, h.heading + (things[n] === 'plot' ? (n % 2) * Math.PI / 2 : rnd() * TAU));
    taken.push([x, y, 6]);
    n++;
  }
  return L.list;
}

/** Every piece a map can ask for, by the styles of its walls and houses: what the loader fetches for a voyage. */
export function wanted(style, walls, houses) {
  return style === 'all' || walls.some((w) => style === `walls:${w}`) || houses.some((h) => style === `houses:${h}`);
}
