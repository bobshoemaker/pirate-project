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
const SMOKE = [[0.97, 0.95, 0.9], [0.86, 0.84, 0.8], [0.7, 0.69, 0.68], [0.55, 0.55, 0.57]];
const SHADOW_LEN = 0.62;

export const foam = [];       // blobs on the water surface
export const air = [];        // smoke, spray, splinters
export const balls = new Map();

export function splash(x, y) {
  for (let i = 0; i < 7; i++) {
    const a = rand(0, TAU), s = rand(3, 9);
    foam.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r0: 1.5, r1: 4.5, life: rand(1, 1.8), age: 0, k: 1, drag: 1.2 });
  }
  for (let i = 0; i < 7; i++) {
    const a = rand(0, TAU), s = rand(2, 12);
    air.push({
      x, y, z: 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(22, 42),
      r0: rand(0.8, 1.4), r1: 0.7, life: 1.4, age: 0, col: i % 2 ? [0.93, 0.98, 0.96] : [0.64, 0.87, 0.9], g: GRAVITY, water: true,
    });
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

/**
 * Two hulls come together at (x, y): splinters and whole planks burst out of
 * the blow, tumbling, and splash down round both ships; the sea is thrown up
 * between them. (nx, ny) runs from one ship to the other; power is 0..1.
 */
export function ram(x, y, nx, ny, power, wind) {
  const tx = -ny, ty = nx;                       // along the line where the hulls meet
  const n = Math.round(10 + 50 * power), planks = Math.round(2 + 10 * power * power);
  for (let i = 0; i < n; i++) {
    // thrown out sideways from the blow, on both sides of the line where they meet, and up
    const side = Math.random() < 0.5 ? -1 : 1, along = rand(-1, 1), s = rand(10, 30 + 50 * power);
    const dx = tx * along + nx * side * rand(0.3, 1), dy = ty * along + ny * side * rand(0.3, 1);
    air.push({
      x: x + rand(-2, 2), y: y + rand(-2, 2), z: rand(3, 8), vx: dx * s, vy: dy * s, vz: rand(15, 35 + 55 * power),
      r0: rand(0.8, 1.6), r1: 0.7, life: rand(0.9, 1.6), age: 0, col: HULL_BITS[i % 3], g: GRAVITY, water: true,
    });
  }
  for (let i = 0; i < planks; i++) {
    // a plank: a few discs in a row, spinning end over end as it flies
    const side = Math.random() < 0.5 ? -1 : 1, s = rand(14, 26 + 40 * power), a = rand(-0.9, 0.9);
    const dx = (tx * Math.sin(a) + nx * side * Math.cos(a)), dy = (ty * Math.sin(a) + ny * side * Math.cos(a));
    air.push({
      x, y, z: rand(4, 8), vx: dx * s, vy: dy * s, vz: rand(28, 40 + 50 * power),
      r0: 0.9, r1: 0.9, life: 3, age: 0, col: HULL_BITS[i % 2 ? 1 : 0], g: GRAVITY, water: true,
      plank: { len: rand(5, 8 + 6 * power), w: rand(1, 1.4), ang: rand(0, TAU), turn: rand(-14, 14), tumble: rand(0, TAU), roll: rand(6, 16) },
    });
  }
  // the sea thrown up between the hulls
  if (power > 0.2) {
    for (let i = 0; i < Math.round(4 + 10 * power); i++) {
      const a = rand(0, TAU), s = rand(4, 16);
      air.push({
        x: x + tx * rand(-6, 6), y: y + ty * rand(-6, 6), z: 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(20, 30 + 40 * power),
        r0: rand(0.9, 1.6), r1: 0.8, life: 1.4, age: 0, col: i % 2 ? [0.93, 0.98, 0.96] : [0.64, 0.87, 0.9], g: GRAVITY, water: true,
      });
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
  for (let i = 0; i < Math.round(2 + 5 * power); i++) {
    const a = rand(0, TAU), s = rand(6, 20);
    air.push({ x, y, z: rand(3, 6), vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(10, 24), r0: rand(0.5, 1), r1: 0.5, life: 1, age: 0, col: HULL_BITS[i % 3], g: GRAVITY, water: true });
  }
  for (let i = 0; i < 3; i++) foam.push({ x: x + rand(-4, 4), y: y + rand(-4, 4), vx: rand(-4, 4), vy: rand(-4, 4), r0: 1.2, r1: 3.5, life: rand(0.8, 1.4), age: 0, k: 0.9, drag: 1.2 });
}

/**
 * A gun goes off: muzzle flash, a gout of smoke blown down the wind, and the
 * balls on their way. side is +1 port, -1 starboard; (rx, ry) points out of
 * that side, or is zero for a fort.
 */
export function muzzle(ev, rx, ry, wind, dx = 0, dy = 0) {
  const x = ev.x + dx, y = ev.y + dy, z = ev.z;
  for (const [id, vx, vy, vz] of ev.balls) balls.set(id, { x, y, z, vx, vy, vz, g: ev.g || GRAVITY, ammo: AMMO[ev.ammo] });
  air.push({ x, y, z, vx: 0, vy: 0, vz: 0, r0: 3.2, r1: 1.5, life: 0.08, age: 0, col: [1, 0.78, 0.3], g: 0 });
  for (let i = 0; i < 4; i++) {
    const s = rand(12, 55);
    const ox = rx || rand(-0.5, 0.5), oy = ry || rand(-0.5, 0.5);
    air.push({
      x: x + ox * rand(0, 3), y: y + oy * rand(0, 3), z: z + rand(-1, 1.5),
      vx: ox * s + wind.x * 6 + rand(-6, 6), vy: oy * s + wind.y * 6 + rand(-6, 6), vz: rand(1, 7),
      r0: rand(1.5, 2.4), r1: rand(3.2, 5), life: rand(0.8, 1.6), age: 0, g: 0, drag: 2.2, smoke: true,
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
    if (p.plank) { p.plank.ang += p.plank.turn * dt; p.plank.tumble += p.plank.roll * dt; }
    if (p.drag) { const k = Math.exp(-dt * p.drag); p.vx *= k; p.vy *= k; }
    if (p.age >= p.life || p.z < 0) {
      if (p.water && p.z < 0) foam.push({ x: p.x, y: p.y, vx: 0, vy: 0, r0: 1, r1: 2.6, life: 0.8, age: 0, k: 0.8 });
      if (p.plank && p.z < 0) splash(p.x, p.y);
      air[i] = air[air.length - 1]; air.pop();
    }
  }
  // a busy sea fills up with foam: keep the newest
  if (foam.length > 6000) foam.splice(0, foam.length - 6000);
}

/** Put the effects into the renderer's disc batches. */
export function draw(renderer, cam, sun, b) {
  const W = renderer.w, H = renderer.h;
  for (const f of foam) {
    const [x, y] = renderer.project(cam, f.x, f.y);
    if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
    const a = f.age / f.life, r = f.r0 + (f.r1 - f.r0) * Math.sqrt(a);
    b.foam.add(x, y, r, r * SQUASH, 0, f.k * Math.pow(1 - a, 1.3), 0, 1);
  }
  for (const ball of balls.values()) {
    const [x, y] = renderer.project(cam, ball.x, ball.y, ball.z);
    if (x < -12 || y < -40 || x > W + 12 || y > H + 12) continue;
    const br = ball.ammo.r;
    b.air.add(Math.round(x) + 0.5, Math.round(y) + 0.5, br, br, 0.1, 0.1, 0.13, 0.6);
    const [sx, sy] = renderer.project(cam, ball.x - sun.x * ball.z * SHADOW_LEN, ball.y - sun.y * ball.z * SHADOW_LEN);
    b.shadows.add(sx, sy, 1.6, 1.6 * SQUASH, 1, 0, 0, 1);
  }
  for (const p of air) {
    const [x, y] = renderer.project(cam, p.x, p.y, p.z);
    if (x < -20 || y < -40 || x > W + 20 || y > H + 20) continue;
    const a = p.age / p.life;
    if (p.plank) {
      // end over end: its length on the screen comes and goes as it tumbles, with its shadow on the water
      const q = p.plank, L = q.len * (0.35 + 0.65 * Math.abs(Math.cos(q.tumble))), cx = Math.cos(q.ang), cy = Math.sin(q.ang) * SQUASH;
      const dark = 0.75 + 0.25 * Math.abs(Math.sin(q.tumble)), [sx, sy] = renderer.project(cam, p.x - sun.x * p.z * SHADOW_LEN, p.y - sun.y * p.z * SHADOW_LEN);
      for (let k = -2; k <= 2; k++) {
        const f = k / 4;
        b.shadows.add(sx + cx * L * f, sy + cy * L * f, 0.9, 0.9 * SQUASH, 1, 0, 0, 1);
        b.air.add(x + cx * L * f, y + cy * L * f, q.w, q.w, p.col[0] * dark, p.col[1] * dark, p.col[2] * dark, 0.6);
      }
      continue;
    }
    let r = p.r0 + (p.r1 - p.r0) * Math.sqrt(a);
    let col = p.col;
    if (p.smoke) {
      col = SMOKE[Math.min(3, Math.floor(a * 4.4))];
      if (a > 0.6) r *= 1 - (a - 0.6) / 0.4 * 0.85;       // puffs shrink away instead of fading
      const [sx, sy] = renderer.project(cam, p.x - sun.x * p.z * SHADOW_LEN, p.y - sun.y * p.z * SHADOW_LEN);
      if (a < 0.5) b.shadows.add(sx, sy, r, r * SQUASH, 1, 0, 0, 1);
    }
    b.air.add(x, y, r, r, col[0], col[1], col[2], 0.6);
    if (p.smoke && r > 1.6) {                             // a lit cap on the sunward side of each puff
      const hi = SMOKE[Math.max(0, Math.min(3, Math.floor(a * 4.4)) - 1)];
      b.air.add(x - r * 0.28, y - r * 0.3, r * 0.62, r * 0.62, hi[0] * 1.03, hi[1] * 1.03, hi[2] * 1.03, 0.6);
    }
  }
}
