/**
 * Effects that only the browser sees: foam on the water, smoke, spray and
 * splinters in the air, and cannonballs in flight. The server says what
 * happened (a broadside, a hit, a splash); this makes it look like it.
 */
import { SQUASH } from '../renderer.js';
import { GRAVITY } from '../sim/ship.js';
import { AMMO } from '../damage.js';

const TAU = Math.PI * 2;
export const rand = (a, b) => a + Math.random() * (b - a);
/** How solid a puff of smoke is at age a (0 to 1 of its life): whole while it is young, then thinning away to nothing. */
export const puffSolid = (a) => a < 0.35 ? 1 : Math.pow(Math.max(0, 1 - (a - 0.35) / 0.65), 1.3);
/** Its tone as it ages: 0 fresh and pale to 3 old and gray (the renderer's PUFF_FS has the colors). */
export const puffTone = (a) => Math.min(3, Math.floor(a * 4.4));
const SHADOW_LEN = 0.62;

export const foam = [];       // blobs on the water surface
export const air = [];        // smoke, spray, splinters
export const balls = new Map();
export const spray = [];      // water in the air: drops and mist (the renderer's spray shader)
export const bank = [];       // the billows of a ship's smoke pots (smokeScreen), drawn by the spray shader too
const BANK_MAX = 900;
const SPRAY_MAX = 2500;

/** A drop of water thrown from (x, y, z) at (vx, vy, vz); r its size in art px. */
export function drop(x, y, z, vx, vy, vz, r = rand(0.35, 0.6)) {
  if (spray.length >= SPRAY_MAX) return;
  spray.push({ x, y, z, vx, vy, vz, r, mist: false, age: 0, life: 3, seed: Math.random() });
}
/** A puff of spray mist at (x, y, z), swelling to r and thinning away over its life. */
export function mist(x, y, z, vx, vy, vz, r, life, jet = false) {
  if (spray.length >= SPRAY_MAX) return;
  spray.push({ x, y, z, vx, vy, vz, r, mist: true, jet, age: 0, life, seed: Math.random() });
}

/**
 * A column of water from (x, y): its head thrown up at vz, falling back under gravity, its foot on the sea; r is
 * its half-width at the foot, art px. It stands while its head rises, then falls back, thinning and shedding drops.
 */
export function column(x, y, vz, r) {
  if (spray.length >= SPRAY_MAX) return;
  spray.push({ x, y, z: 0, vx: 0, vy: 0, vz, v0: vz, r, column: true, age: 0, life: 2 * vz / GRAVITY, seed: Math.random() });
}

/**
 * Water thrown up at (x, y) by a shot: a tall narrow column of it that leaps up, hangs and falls back in drops, a
 * shorter one or two beside it, a crown of spray thrown out low round its foot, and foam where it all comes down.
 * size: 1 for a cannonball, more for something bigger.
 */
export function splash(x, y, size = 1) {
  const k = Math.sqrt(size);
  // a ring of broken water spreading from its foot
  for (let i = 0, n = Math.round(14 * k); i < n; i++) {
    const a = (i / n) * TAU + rand(-0.15, 0.15), s = rand(9, 13) * k;
    foam.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r0: 0.6, r1: rand(1.2, 1.9) * k, life: rand(0.9, 1.4), age: 0, k: 0.85, drag: 1.6 });
  }
  // the columns: one tall (5 to 10 art px for a cannonball: its head thrown up at v reaches v * v / 2g), and a
  // shorter one or two beside it
  column(x, y, Math.sqrt(2 * GRAVITY * rand(5, 10)) * k, 1.8 * k);
  for (let i = 0, n = size > 1.2 ? 2 : 1 + (Math.random() < 0.5 ? 1 : 0); i < n; i++) {
    const a = rand(0, TAU), o = rand(0.8, 1.6) * k;
    column(x + Math.cos(a) * o, y + Math.sin(a) * o * 0.6, Math.sqrt(2 * GRAVITY * rand(2.5, 5)) * k, rand(0.8, 1.1) * k);
  }
  // drops flung up the column with it
  for (let i = 0; i < Math.round(5 * size); i++) {          // a few: their dithered trails, many together, read as specks
    const a = rand(0, TAU), s = rand(1.5, 5) * k;
    drop(x + rand(-1, 1), y + rand(-1, 1), 0.3, Math.cos(a) * s, Math.sin(a) * s, Math.sqrt(2 * GRAVITY * rand(3, 9)) * k, rand(0.4, 0.75));
  }
  // the crown: thrown out low round its foot
  for (let i = 0; i < Math.round(14 * size); i++) {
    const a = (i / Math.round(14 * size)) * TAU + rand(-0.2, 0.2), s = rand(8, 16) * k;
    drop(x, y, 0.3, Math.cos(a) * s, Math.sin(a) * s, rand(12, 24), rand(0.3, 0.5));
  }
}

export function burst(x, y, z, cols, n, up, wind) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(8, 34);
    air.push({
      x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(up * 0.4, up),
      r0: rand(0.8, 1.5), r1: 0.7, life: 1.2, age: 0, col: cols[i % cols.length], g: GRAVITY, water: true,
    });
  }
  for (let i = 0; i < 4; i++) {
    air.push({
      x, y, z: z + 1, vx: rand(-8, 8) + wind.x * 6, vy: rand(-8, 8) + wind.y * 6, vz: rand(3, 9),
      r0: 2, r1: rand(3.5, 5.5), life: rand(0.7, 1.3), age: 0, g: 0, drag: 2, smoke: true,
    });
  }
}

export const HULL_BITS = [[0.44, 0.28, 0.17], [0.78, 0.63, 0.42], [0.3, 0.2, 0.13]];
export const RIG_BITS = [[0.96, 0.93, 0.84], [0.86, 0.8, 0.66], [0.45, 0.3, 0.2]];
export const LAND_BITS = [[0.92, 0.85, 0.62], [0.55, 0.57, 0.62], [0.3, 0.56, 0.32]];
export const WALL_BITS = [[0.62, 0.6, 0.56], [0.74, 0.71, 0.64], [0.5, 0.49, 0.47], [0.83, 0.79, 0.7]];   // chips of stone and mortar off a fort's walls

// ---------------------------------------------------------------------------
// Wreckage: planks, broken timbers, spars and splinters, each a real box
// that tumbles through the air (drawn by the renderer's box shader). Planks
// and timbers that land float, settle flat, bob a while and sink; splinters
// go straight under.
// ---------------------------------------------------------------------------
export const debris = [];
const DEBRIS_MAX = 700;
// oak as it is inside, weathered planking, tarred wales, and a little of the paint
const WOOD = [[0.80, 0.62, 0.40], [0.70, 0.52, 0.33], [0.58, 0.41, 0.25], [0.42, 0.28, 0.17], [0.30, 0.21, 0.14]];
const PAINT = [[0.78, 0.62, 0.26], [0.20, 0.18, 0.17], [0.55, 0.20, 0.15]];
const woodCol = () => (Math.random() < 0.12 ? PAINT[Math.floor(Math.random() * PAINT.length)] : WOOD[Math.floor(Math.random() * WOOD.length)]);
const SIZES = {
  plank: () => [rand(3, 6), rand(0.6, 0.95), 0.32],
  timber: () => [rand(1.2, 2.2), rand(0.8, 1.3), rand(0.7, 1.1)],
  splinter: () => [rand(0.9, 2), 0.3, 0.3],
  spar: () => [rand(6, 10), 0.75, 0.75],
};

// quaternions [w, x, y, z]
const qmul = (a, b) => [
  a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
  a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
  a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
];
const qnorm = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return [q[0] / l, q[1] / l, q[2] / l, q[3] / l]; };
function qrand() {
  const u1 = Math.random(), u2 = Math.random() * TAU, u3 = Math.random() * TAU;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return [a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3)];
}
/** The rotation as a matrix, by rows: world = R * local. */
function qmat(q, R) {
  const [w, x, y, z] = q;
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y);
  R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x);
  R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y);
  return R;
}
function qslerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map((v) => -v); d = -d; }
  return qnorm(a.map((v, i) => v + (b[i] - v) * t));
}
const _R = new Float32Array(9);

/**
 * Throw a piece of wreckage from (x, y, z) at (vx, vy, vz). kind: plank,
 * timber, splinter or spar. spin: how hard it tumbles (rad/s).
 */
export function wreck(kind, x, y, z, vx, vy, vz, spin, col = woodCol()) {
  if (debris.length >= DEBRIS_MAX) debris.splice(0, debris.length - DEBRIS_MAX + 1);
  const h = SIZES[kind]();
  // a long piece turns end over end about its width far more than it rolls along its length
  const ax = rand(-0.3, 0.3), ay = rand(-1, 1), az = rand(-1, 1), l = Math.hypot(ax, ay, az) || 1;
  debris.push({
    kind, x, y, z, vx, vy, vz, q: qrand(), w: [ax / l * spin, ay / l * spin, az / l * spin], h, col,
    afloat: false, age: 0, float: rand(4, 9), seed: Math.random(),
  });
}

/**
 * A spray of wreckage out of a blow at (x, y, z): thrown along (dx, dy) and to
 * either side of it (both ways if both), and up. n: { plank, timber, splinter, spar }.
 */
function scatter(x, y, z, dx, dy, n, speed, up, both = true) {
  const tx = -dy, ty = dx;
  for (const kind of ['plank', 'timber', 'splinter', 'spar']) {
    for (let i = 0; i < (n[kind] || 0); i++) {
      const side = both && Math.random() < 0.5 ? -1 : 1, along = rand(-0.9, 0.9);
      const ox = dx * side * rand(0.35, 1) + tx * along, oy = dy * side * rand(0.35, 1) + ty * along;
      const s = speed * rand(0.5, 1.1) * (kind === 'splinter' ? 1.3 : kind === 'spar' ? 0.6 : 1);
      wreck(kind, x + rand(-2, 2), y + rand(-2, 2), z + rand(-1, 2), ox * s, oy * s, up * rand(0.55, 1.1) * (kind === 'spar' ? 0.6 : 1),
        (kind === 'splinter' ? rand(10, 22) : kind === 'spar' ? rand(2, 5) : rand(5, 13)));
    }
  }
}

/**
 * Two hulls come together at (x, y): planks, broken timbers and splinters burst
 * out of the blow and tumble down round both ships; the sea is thrown up
 * between them. (nx, ny) runs from one ship to the other; power is 0..1.
 */
export function ram(x, y, nx, ny, power, wind) {
  scatter(x, y, 6, nx, ny, {
    plank: Math.round(2 + 9 * power * power), timber: Math.round(1 + 4 * power), splinter: Math.round(5 + 16 * power),
  }, 16 + 34 * power, 22 + 48 * power);
  const tx = -ny, ty = nx;
  // the sea thrown up between the hulls: a sheet of spray along the line where they meet
  if (power > 0.2) {
    for (let i = 0; i < Math.round(10 + 26 * power); i++) {
      const along = rand(-1, 1), side = Math.random() < 0.5 ? -1 : 1, s = rand(4, 12 + 10 * power);
      drop(x + tx * along * 8, y + ty * along * 8, 0.5, nx * side * s + tx * along * 4, ny * side * s + ty * along * 4, rand(18, 30 + 34 * power), rand(0.35, 0.65));
    }
    // white water thrown up out of the gap, in jets along it
    for (let i = 0; i < Math.round(2 + 4 * power); i++) {
      const along = rand(-1, 1) * 8, side = Math.random() < 0.5 ? -1 : 1;
      mist(x + tx * along, y + ty * along, 0.5, nx * side * rand(2, 6), ny * side * rand(2, 6), rand(16, 22 + 18 * power), rand(1.6, 2.6), rand(0.5, 0.8), true);
    }
    for (let i = 0; i < 10; i++) {
      const a = rand(0, TAU), s = rand(3, 12);
      foam.push({ x: x + tx * rand(-10, 10), y: y + ty * rand(-10, 10), vx: Math.cos(a) * s, vy: Math.sin(a) * s, r0: 1.5, r1: 5, life: rand(1.2, 2.2), age: 0, k: 1, drag: 1.2 });
    }
  }
  // a puff of dust and splintered paint
  for (let i = 0; i < Math.round(1 + 3 * power); i++) {
    air.push({
      x, y, z: 6, vx: rand(-6, 6) + wind.x * 5, vy: rand(-6, 6) + wind.y * 5, vz: rand(2, 6),
      r0: 1.6, r1: rand(3, 4.5), life: rand(0.5, 0.9), age: 0, g: 0, drag: 2.4, smoke: true,
    });
  }
}

/** Hulls grinding along each other: a spit of splinters and churned foam. */
export function scrape(x, y, power) {
  const a = rand(0, TAU);
  scatter(x, y, 4, Math.cos(a), Math.sin(a), { splinter: Math.round(1 + 3 * power) }, 14, 18);
  for (let i = 0; i < 3; i++) foam.push({ x: x + rand(-4, 4), y: y + rand(-4, 4), vx: rand(-4, 4), vy: rand(-4, 4), r0: 1.2, r1: 3.5, life: rand(0.8, 1.4), age: 0, k: 0.9, drag: 1.2 });
}

/** A ball through her side at (x, y, z): splinters and now and then a piece of plank, and a puff of smoke. */
export function hullHit(x, y, z, wind) {
  const a = rand(0, TAU);
  scatter(x, y, z, Math.cos(a), Math.sin(a), { splinter: Math.round(rand(4, 8)), plank: Math.random() < 0.35 ? 1 : 0, timber: Math.random() < 0.25 ? 1 : 0 }, 22, 34);
  for (let i = 0; i < 3; i++) {
    air.push({
      x, y, z: z + 1, vx: rand(-8, 8) + wind.x * 6, vy: rand(-8, 8) + wind.y * 6, vz: rand(3, 9),
      r0: 2, r1: rand(3.5, 5.5), life: rand(0.7, 1.3), age: 0, g: 0, drag: 2, smoke: true,
    });
  }
}

/** A magazine goes up: her timbers blown every way. */
export function blowUp(x, y) {
  for (let i = 0; i < 3; i++) {
    const a = rand(0, TAU);
    scatter(x, y, 8, Math.cos(a), Math.sin(a), { plank: 6, timber: 4, splinter: 10, spar: i === 0 ? 2 : 0 }, 60, 90);
  }
}

/** A mast goes over the side at (x, y, z): pieces of the spar and its yards. */
export function mastFall(x, y, z, dx, dy) {
  scatter(x, y, z, dx, dy, { spar: 2, splinter: 6, timber: 1 }, 18, 20, false);
}

/**
 * A gun goes off: muzzle flash, a gout of smoke blown down the wind, and the
 * balls on their way. side is +1 port, -1 starboard; (rx, ry) points out of
 * that side, or is zero for a fort.
 */
export function muzzle(ev, rx, ry, wind, dx = 0, dy = 0) {
  const x = ev.x + dx, y = ev.y + dy, z = ev.z;
  const flash = ev.flash || 1, smoke = ev.smoke || 1;
  // red-hot shot from a shot furnace glows; a mortar's bomb is bigger, its fuse burning
  for (const [id, vx, vy, vz] of ev.balls) balls.set(id, { x, y, z, vx, vy, vz, g: ev.g || GRAVITY, ammo: AMMO[ev.ammo], hot: !!ev.hot, bomb: !!ev.mortar });
  air.push({ x, y, z, vx: 0, vy: 0, vz: 0, r0: 3.2 * flash, r1: 1.5 * flash, life: 0.08 * Math.sqrt(flash), age: 0, col: [1, 0.78, 0.3], g: 0 });
  for (let i = 0; i < Math.round(4 * smoke); i++) {
    const s = rand(12, 55);
    const ox = rx || rand(-0.5, 0.5), oy = ry || rand(-0.5, 0.5);
    air.push({
      x: x + ox * rand(0, 3), y: y + oy * rand(0, 3), z: z + rand(-1, 1.5),
      vx: ox * s + wind.x * 6 + rand(-6, 6), vy: oy * s + wind.y * 6 + rand(-6, 6), vz: rand(1, 7),
      r0: rand(1.5, 2.4), r1: rand(3.2, 5) * smoke, life: rand(0.8, 1.6) * Math.sqrt(smoke), age: 0, g: 0, drag: 2.2, smoke: true,
    });
  }
}

/** Swivels or muskets going off along a ship's rail towards her enemy: little puffs of smoke. */
export function volley(view, foe, n, wind) {
  const a = Math.atan2(foe.y - view.y, foe.x - view.x), half = view.ship.half;
  for (let i = 0; i < n; i++) {
    const al = rand(-0.6, 0.6) * half;
    air.push({
      x: view.x + Math.cos(view.heading) * al + Math.cos(a) * 9, y: view.y + Math.sin(view.heading) * al + Math.sin(a) * 9, z: 9,
      vx: Math.cos(a) * 14 + wind.x * 5, vy: Math.sin(a) * 14 + wind.y * 5, vz: rand(1, 4),
      r0: 1, r1: rand(2, 3), life: rand(0.6, 1), age: 0, g: 0, drag: 2.2, smoke: true,
    });
  }
}

/** Smoke and flames from a ship on fire. */
export function flames(ship, view, dt, wind) {
  if (Math.random() >= dt * (2 + 10 * ship.fire)) return;
  const fx = Math.cos(view.heading), fy = Math.sin(view.heading), al = rand(-0.65, 0.5) * ship.half, ac = rand(-5, 5);
  const x = view.x + fx * al - fy * ac, y = view.y + fy * al + fx * ac;
  air.push({ x, y, z: 7, vx: wind.x * 8, vy: wind.y * 8, vz: rand(6, 12), r0: rand(1.2, 2), r1: rand(4, 7), life: rand(1.5, 2.5), age: 0, g: 0, drag: 0.6, smoke: true });
  if (Math.random() < 0.5) air.push({ x, y, z: 6, vx: 0, vy: 0, vz: rand(4, 10), r0: 1.4, r1: 0.4, life: 0.5, age: 0, g: 0, col: [1, 0.55 + Math.random() * 0.3, 0.15] });
}

/**
 * The smoke of a ship's smoke pots (a consumable). The pots hang over her sides, two a side, and each pours smoke:
 * it boils off the pot small, dense and dirty, swells as it climbs, is taken by the wind and rolls away down it in a
 * long bank, paling as it goes (some billows stay grayer than others), and thins to wisps at the far end. So a ship lying still sits in the head of her bank,
 * and one under sail drags it out astern of her.
 */
const POTS = [[0.55, 1], [0.55, -1], [-0.5, 1], [-0.5, -1]];     // along her (of her half length), and which side
const POT_RATE = 5.5;                                              // billows a second from each pot
const WIND_DRIFT = 16;                                             // art px a second the wind carries the bank
export function smokeScreen(ship, view, dt, wind) {
  const fx = Math.cos(view.heading), fy = Math.sin(view.heading), beam = (ship.info?.beam || 8) + 1.5;
  const sv = ship.speed || 0;
  view.potT = (view.potT || 0) + dt * POT_RATE * POTS.length;
  while (view.potT >= 1) {
    view.potT -= 1;
    if (bank.length >= BANK_MAX) continue;
    const [al, side] = POTS[(view.potN = ((view.potN || 0) + 1) % POTS.length)];
    const along = al * ship.half + rand(-2, 2), across = side * beam;
    const x = view.x + fx * along - fy * across, y = view.y + fy * along + fx * across;
    bank.push({
      x, y, z: rand(2, 4),
      // thrown out from her side with a little of her own way, then the wind has it
      vx: fx * sv * 0.35 - fy * side * rand(3, 8) + rand(-2, 2), vy: fy * sv * 0.35 + fx * side * rand(3, 8) + rand(-2, 2), vz: rand(7, 12),
      wx: wind.x * WIND_DRIFT * rand(0.8, 1.2), wy: wind.y * WIND_DRIFT * rand(0.8, 1.2),
      r0: rand(2, 3), r1: rand(13, 21), life: rand(5.5, 8), age: 0, seed: Math.random(),
      dirt: rand(0.7, 1), gray: Math.random() < 0.4 ? rand(0.2, 0.45) : 0, curl: rand(0, TAU), turn: rand(0.9, 1.7) * (Math.random() < 0.5 ? -1 : 1), amp: rand(2, 5),
    });
    // the pot itself, burning: a spit of flame now and then
    if (Math.random() < 0.25) air.push({ x, y, z: 3, vx: 0, vy: 0, vz: rand(3, 7), r0: 1.2, r1: 0.4, life: 0.35, age: 0, g: 0, col: [1, 0.55 + Math.random() * 0.25, 0.15] });
  }
}
/** How big a billow of the bank is at its age (0..1 of its life): it swells fast off the pot, then slowly. */
const billowR = (p, a) => p.r0 + (p.r1 - p.r0) * (1 - Math.exp(-3.2 * a)) / (1 - Math.exp(-3.2));
/** How thick it is: solid (3) for the first two fifths of its life, then thinning to nothing. */
const billowThick = (a) => (a < 0.4 ? 3 : 3 * Math.pow(1 - (a - 0.4) / 0.6, 1.3));

export function update(dt) {
  for (const [id, b] of balls) {
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= b.g * dt;
    // the server says where each ball lands; this is only in case that word never comes
    if (b.z < -3) balls.delete(id);
  }
  for (let i = foam.length - 1; i >= 0; i--) {
    const f = foam[i];
    f.age += dt;
    if (f.age >= f.life) { foam[i] = foam[foam.length - 1]; foam.pop(); continue; }
    f.x += f.vx * dt; f.y += f.vy * dt;
    if (f.drag) { const k = Math.exp(-dt * f.drag); f.vx *= k; f.vy *= k; }
  }
  for (let i = air.length - 1; i >= 0; i--) {
    const p = air[i];
    p.age += dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.g * dt;
    if (p.drag) { const k = Math.exp(-dt * p.drag); p.vx *= k; p.vy *= k; }
    if (p.age >= p.life || p.z < 0) {
      if (p.water && p.z < 0) foam.push({ x: p.x, y: p.y, vx: 0, vy: 0, r0: 1, r1: 2.6, life: 0.8, age: 0, k: 0.8 });
      air[i] = air[air.length - 1]; air.pop();
    }
  }
  for (let i = bank.length - 1; i >= 0; i--) {
    const p = bank[i];
    p.age += dt;
    if (p.age >= p.life) { bank[i] = bank[bank.length - 1]; bank.pop(); continue; }
    // the wind takes it: it comes up to the wind's pace, rolling as it goes, and stops climbing
    const k = 1 - Math.exp(-dt * 0.9), c = p.curl + p.age * p.turn;
    p.vx += (p.wx - p.vx) * k; p.vy += (p.wy - p.vy) * k;
    p.x += (p.vx + Math.cos(c) * p.amp) * dt; p.y += (p.vy + Math.sin(c) * p.amp) * dt;
    p.vz *= Math.exp(-dt * 0.8); p.z += p.vz * dt;
  }
  updateDebris(dt);
  for (let i = spray.length - 1; i >= 0; i--) {
    const p = spray[i];
    p.age += dt;
    if (p.column) {
      // its head rises and falls back; falling, the water comes away from it in drops
      p.z = Math.max(0, p.v0 * p.age - 0.5 * GRAVITY * p.age * p.age);
      const fall = p.age - p.v0 / GRAVITY;
      if (fall > 0 && p.z > 1 && Math.random() < dt * 30 * p.r) {
        const a = rand(0, TAU), s = rand(2, 7);
        drop(p.x + rand(-0.5, 0.5) * p.r, p.y, p.z * rand(0.6, 1), Math.cos(a) * s, Math.sin(a) * s, rand(-14, 4), rand(0.35, 0.6));
      }
      if (p.age >= p.life) {
        foam.push({ x: p.x, y: p.y, vx: 0, vy: 0, r0: p.r * 0.6, r1: p.r * 1.8, life: 1.1, age: 0, k: 0.8, drag: 1 });
        spray[i] = spray[spray.length - 1]; spray.pop();
      }
      continue;
    }
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    if (p.jet) p.vz -= GRAVITY * dt;                 // white water: thrown up, and falls back
    else if (p.mist) { const k = Math.exp(-dt * 1.5); p.vx *= k; p.vy *= k; p.vz *= k; }
    else { p.vz -= GRAVITY * dt; const k = Math.exp(-dt * 0.3); p.vx *= k; p.vy *= k; }
    if (p.age >= p.life || ((!p.mist || p.jet) && p.z < 0)) {
      // where a drop comes down, a fleck of foam
      if (!p.mist && Math.random() < 0.5) foam.push({ x: p.x, y: p.y, vx: 0, vy: 0, r0: 0.6, r1: 1.6, life: 0.6, age: 0, k: 0.6 });
      spray[i] = spray[spray.length - 1]; spray.pop();
    }
  }
  // a busy sea fills up with foam: keep the newest
  if (foam.length > 6000) foam.splice(0, foam.length - 6000);
}

/** Wreckage tumbling down; afloat, settling flat, bobbing, and going under. */
function updateDebris(dt) {
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.age += dt;
    if (!d.afloat) {
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vz -= GRAVITY * dt;
      const k = Math.exp(-dt * 0.4); d.vx *= k; d.vy *= k;
      // turn by its spin: q' = q + (w q) dt / 2
      const [wx, wy, wz] = d.w, q = d.q;
      const dq = qmul([0, wx, wy, wz], q);
      d.q = qnorm(q.map((v, j) => v + dq[j] * dt * 0.5));
      if (d.z <= 0.2 && d.vz < 0) {
        // into the sea: a splinter goes under, anything bigger floats
        if (d.kind === 'splinter') {
          foam.push({ x: d.x, y: d.y, vx: 0, vy: 0, r0: 1, r1: 2.6, life: 0.8, age: 0, k: 0.8 });
          debris[i] = debris[debris.length - 1]; debris.pop(); continue;
        }
        // a slap of foam, bigger for a bigger piece, and a few fine drops
        const big = d.h[0] * d.h[1];
        for (let k = 0; k < 3 + Math.min(4, big); k++) {
          const a = rand(0, TAU), s = rand(2, 7);
          foam.push({ x: d.x, y: d.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r0: 1.2, r1: rand(2.5, 3 + big * 0.5), life: rand(0.9, 1.6), age: 0, k: 1, drag: 1.4 });
        }
        for (let k = 0; k < 3 + Math.min(6, big * 2); k++) {
          const a = rand(0, TAU), s = rand(3, 8);
          drop(d.x, d.y, 0.3, Math.cos(a) * s + d.vx * 0.2, Math.sin(a) * s + d.vy * 0.2, rand(10, 16 + big * 2), rand(0.3, 0.5));
        }
        d.afloat = true; d.age = 0; d.z = 0; d.vz = 0; d.vx *= 0.25; d.vy *= 0.25;
      }
      if (d.age > 12) { debris[i] = debris[debris.length - 1]; debris.pop(); }
      continue;
    }
    // afloat: drifting to a stop, turning to lie flat on the water, bobbing on the swell, and at last waterlogged and gone
    const k = Math.exp(-dt * 0.9); d.vx *= k; d.vy *= k;
    d.x += d.vx * dt; d.y += d.vy * dt;
    const R = qmat(d.q, _R), yaw = Math.atan2(R[3], R[0]);
    const flat = [Math.cos(yaw / 2), 0, 0, Math.sin(yaw / 2)];
    // rocking a little as the swell runs under it
    const rock = [Math.cos(0.05 * Math.sin(d.age * 2.3 + d.seed * 9)), Math.sin(0.05 * Math.sin(d.age * 2.3 + d.seed * 9)), 0, 0];
    d.q = qslerp(d.q, qmul(flat, rock), 1 - Math.exp(-dt * 4));
    const sink = Math.max(0, d.age - d.float) * 0.5;
    d.z = d.h[2] * 0.25 + 0.15 * Math.sin(d.age * 2.2 + d.seed * 6) - sink;
    if (d.age < 0.6 && Math.random() < dt * 6) foam.push({ x: d.x + rand(-2, 2), y: d.y + rand(-2, 2), vx: 0, vy: 0, r0: 1.2, r1: 3, life: 0.9, age: 0, k: 0.7 });
    if (d.z < -d.h[2] * 2 - 1) { debris[i] = debris[debris.length - 1]; debris.pop(); }
  }
}

/** Put the effects into the renderer's disc batches. */
export function draw(renderer, cam, sun, b) {
  const W = renderer.w, H = renderer.h;
  // the wreckage: boxes for the renderer (in the air, or afloat under the ships), and shadows under what flies
  const SQ2 = SQUASH * SQUASH;
  for (const d of debris) {
    const [x, y] = renderer.project(cam, d.x, d.y, d.z);
    const reach = d.h[0] + 4;
    if (x < -reach || y < -reach - 40 || x > W + reach || y > H + reach) continue;
    const R = qmat(d.q, _R), near = (y - H / 2 + d.z) / SQ2 + d.z;
    (d.afloat ? b.flotsam : b.debris)?.add(x, y, d.z, near, d.h[0], d.h[1], d.h[2], d.seed, R, d.col[0], d.col[1], d.col[2], true);
    if (!d.afloat && d.z > 0.5) {
      // a shadow along its length, laid on the water away from the sun
      const gx = d.x - sun.x * d.z * SHADOW_LEN, gy = d.y - sun.y * d.z * SHADOW_LEN;
      const lx = R[0] * d.h[0], ly = R[3] * d.h[0], w = Math.max(0.7, d.h[1] * 0.9);
      for (let k = -2; k <= 2; k++) {
        const [sx, sy] = renderer.project(cam, gx + lx * k / 2.5, gy + ly * k / 2.5);
        b.shadows.add(sx, sy, w, w * SQUASH, 1, 0, 0, 1);
      }
    }
  }
  for (const f of foam) {
    const [x, y] = renderer.project(cam, f.x, f.y);
    if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
    const a = f.age / f.life, r = f.r0 + (f.r1 - f.r0) * Math.sqrt(a);
    b.foam.add(x, y, r, r * SQUASH, 0, f.k * Math.pow(1 - a, f.fade || 1.3), 0, 1);   // fade: how fast it thins (a wake's churn fast, with a long tail)
  }
  // the banks of smoke: the far billows first, so the near ones lie over them, each with its shadow on the water
  // while it is thick
  const smoke = b.smoke || b.spray;      // the smoke's own batch, see-through where it is thin (the renderer's scene.smoke)
  if (smoke && bank.length) {
    const seen = [];
    for (const p of bank) {
      const a = p.age / p.life, r = billowR(p, a);
      const [x, y] = renderer.project(cam, p.x, p.y, p.z);
      if (x < -r - 4 || y < -r - 4 || x > W + r + 4 || y > H + r + 4) continue;
      seen.push([y + p.z * 0.5, x, y, r, a, p]);
    }
    seen.sort((p, q) => p[0] - q[0]);
    for (const [, x, y, r, a, p] of seen) {
      const thick = billowThick(a);
      if (thick > 1.5) {
        const [sx, sy] = renderer.project(cam, p.x - sun.x * p.z * SHADOW_LEN, p.y - sun.y * p.z * SHADOW_LEN);
        b.shadows.add(sx, sy, r * 0.8, r * 0.8 * SQUASH, 1, 0, 0, 1);
      }
      smoke.add(x, y, Math.max(p.gray, (1 - a / 0.4) * p.dirt), 0, r, thick, 2, p.seed);
    }
  }
  // water in the air: each drop with a streak back along its flight, the mist swelling as it thins
  if (b.spray) {
    for (const p of spray) {
      const [x, y] = renderer.project(cam, p.x, p.y, p.z);
      if (x < -12 || y < -40 || x > W + 12 || y > H + 12) continue;
      if (p.column) {
        // from its foot on the sea up to its head; it thins as it falls back, and widens a little as it comes apart
        const [fx0, fy0] = renderer.project(cam, p.x, p.y, 0), up = p.v0 / GRAVITY, fall = Math.max(0, (p.age - up) / up);
        b.spray.add(x, y, x - fx0, y - fy0, p.r, Math.min(1, 1.15 - fall), 3, p.seed);
      } else if (p.mist) {
        // it swells, then shrinks away
        const a = p.age / p.life, r = p.r * (a < 0.3 ? 0.6 + a / 0.3 * 0.4 : 1 - (a - 0.3) / 0.7 * 0.9);
        b.spray.add(x, y, 0, 0, r, 1, 1, p.seed);
      } else {
        const [vx, vy] = renderer.projectDir(cam, p.vx, p.vy);
        let sx = vx * 0.045, sy = (vy - p.vz) * 0.045;
        const L = Math.hypot(sx, sy);
        if (L > 3) { sx *= 3 / L; sy *= 3 / L; }
        b.spray.add(x, y, sx, sy, p.r, 0.95, 0, p.seed);
      }
    }
  }
  for (const ball of balls.values()) {
    const [x, y] = renderer.project(cam, ball.x, ball.y, ball.z);
    if (x < -12 || y < -40 || x > W + 12 || y > H + 12) continue;
    const br = ball.bomb ? 2 : ball.ammo.r;
    if (ball.hot) b.air.add(Math.round(x) + 0.5, Math.round(y) + 0.5, br + 0.6, br + 0.6, 1, 0.42, 0.1, 0.6);
    else b.air.add(Math.round(x) + 0.5, Math.round(y) + 0.5, br, br, 0.1, 0.1, 0.13, 0.6);
    if (ball.bomb && Math.random() < 0.7) b.air.add(Math.round(x) + 1.5, Math.round(y) - 1.5, 0.7, 0.7, 1, 0.85, 0.35, 0.6);   // the fuse
    const [sx, sy] = renderer.project(cam, ball.x - sun.x * ball.z * SHADOW_LEN, ball.y - sun.y * ball.z * SHADOW_LEN);
    b.shadows.add(sx, sy, 1.6, 1.6 * SQUASH, 1, 0, 0, 1);
  }
  for (const p of air) {
    const [x, y] = renderer.project(cam, p.x, p.y, p.z);
    if (x < -20 || y < -40 || x > W + 20 || y > H + 20) continue;
    const a = p.age / p.life;
    const r = p.r0 + (p.r1 - p.r0) * Math.sqrt(a);
    if (p.smoke) {
      // a puff of smoke swells and thins away see-through, in the smoke's own batch (the renderer's scene.puffs)
      const [sx, sy] = renderer.project(cam, p.x - sun.x * p.z * SHADOW_LEN, p.y - sun.y * p.z * SHADOW_LEN);
      if (a < 0.5) b.shadows.add(sx, sy, r, r * SQUASH, 1, 0, 0, 1);
      b.puffs?.add(x, y, r, r, puffTone(a), 0, 0, puffSolid(a));
      continue;
    }
    b.air.add(x, y, r, r, p.col[0], p.col[1], p.col[2], 0.6);
  }
}
