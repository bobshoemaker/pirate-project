// The mortar is the siege gun: it reaches past a fort's guns (not a castle's), and a bomb on a fort's walls does them
// as much harm as BOMB.walls round shot, BOMB.nearWalls if it bursts just outside them (World.updateBalls, hitSite in
// src/sim/voyage.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { AMMO } from '../src/damage.js';
import { BOMB } from '../src/sim/world.js';
import { MORTAR_MAX, BOMB_R } from '../src/sim/guns.js';
import { SITE_KINDS } from '../src/sim/maps.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
const world = () => { const w = new Voyage('strait', polys, { ...quiet, debug: true }); return { w, p: w.join({ name: 'T', gold: 500 }) }; };
const BALL = AMMO.round.hull * 2;     // what one round shot at full power takes off a fort's walls

/** Drop a bomb straight down at `off` px out from a fort's middle, to seaward: the walls' harm, and the burst. */
function drop(w, p, q, off, extra = {}) {
  const ax = q.x - q.fort.x, ay = q.y - q.fort.y, d = Math.hypot(ax, ay) || 1;
  const x = q.fort.x + ax / d * off, y = q.fort.y + ay / d * off;
  w.balls.length = 0; w.drain();
  const hp = q.hp;
  w.balls.push({ id: 1, x, y, z: 8.5, x0: x, y0: y, vx: 0, vy: 0, vz: -10, g: 70, from: p.ship, ammo: AMMO.round, kind: 'round', bomb: true, power: 1, ...extra });
  for (let i = 0; i < 120 && w.balls.length; i++) w.updateBalls(1 / 60);
  const burst = w.drain().find((e) => e.t === 'hit' && e.k === 'bomb');
  return { harm: hp - q.hp, burst };
}

test('the mortar reaches past a fort\'s guns, and an outpost\'s, but not a castle\'s', () => {
  assert.ok(MORTAR_MAX > SITE_KINDS.fort.range, `${MORTAR_MAX} against a fort's ${SITE_KINDS.fort.range}`);
  assert.ok(MORTAR_MAX > SITE_KINDS.outpost.range);
  assert.ok(MORTAR_MAX < SITE_KINDS.castle.range, 'a castle must still be closed with');
});

test('a bomb on a fort\'s walls does them as much harm as ten round shot', () => {
  const { w, p } = world();
  for (const q of w.places.filter((o) => o.hpMax > 0)) {
    const { harm, burst } = drop(w, p, q, q.radius * 0.5);
    assert.ok(burst, `${q.name}: it burst`);
    assert.equal(harm, BALL * BOMB.walls, q.name);
  }
});

test('a heavier charge hits the walls harder too', () => {
  const { w, p } = world();
  const q = w.places.find((o) => o.hpMax > 0);
  assert.equal(drop(w, p, q, q.radius * 0.5, { bombHull: 1.2 }).harm, BALL * BOMB.walls * 1.2);
});

test('a bomb bursting just outside the walls shakes them half as hard, and one farther off not at all', () => {
  const { w, p } = world();
  for (const q of w.places.filter((o) => o.hpMax > 0)) {
    const wall = q.radius * 0.9;
    const near = drop(w, p, q, wall + BOMB_R * 0.5);
    assert.ok(near.burst, `${q.name}: it burst`);
    assert.equal(near.harm, BALL * BOMB.nearWalls, `${q.name}: just outside its walls`);
    const far = drop(w, p, q, wall + BOMB_R + 6);
    assert.equal(far.harm, 0, `${q.name}: well clear of its walls`);
  }
});

test('a fort falls to about ten bombs, a castle to about fifteen, even fired from as far as the mortar reaches', () => {
  // the share of bombs that burst on the walls and just outside them, falling anywhere within the mortar's scatter
  // at its full reach (src/sim/world.js fireMortar: uniform over a disc)
  const scatter = 0.1 * MORTAR_MAX + 6;
  const perBomb = (radius) => {
    const wall = Math.min(radius * 0.9, scatter), out = Math.min(radius * 0.9 + BOMB_R, scatter);
    const on = (wall / scatter) ** 2, near = (out / scatter) ** 2 - on;
    return BALL * (on * BOMB.walls + near * BOMB.nearWalls);
  };
  const fort = SITE_KINDS.fort.hp / perBomb(SITE_KINDS.fort.radius);
  const castle = SITE_KINDS.castle.hp / perBomb(SITE_KINDS.castle.radius);
  assert.ok(fort > 6 && fort < 13, `a fort: ${fort.toFixed(1)} bombs`);
  assert.ok(castle > 11 && castle < 19, `a castle: ${castle.toFixed(1)} bombs`);
});
