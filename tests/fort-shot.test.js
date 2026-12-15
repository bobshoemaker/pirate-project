// Shot at a fort or a village: only a ball that reaches the walls counts against a fort, and it stops there, not
// short of them on the shore (hitSite and clearedGround in src/sim/voyage.js, World.updateBalls).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { AMMO } from '../src/damage.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
// The map's own traffic always sails (Voyage ignores opts.npcs): clear it, or a ship near a fort can take the shot.
const world = () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  for (const k of Object.keys(w.npcCounts)) w.npcCounts[k] = 0;
  for (const s of [...w.ships.values()]) if (s.ai) w.ships.delete(s.id);
  return { w, p: w.join({ name: 'T', gold: 500 }) };
};
/** Fire one round shot at the site from `range` px to seaward of its middle, rising at `vz`: where it ends, and how. */
function shoot(w, p, q, range, vz = 18) {
  const ax = q.x - q.fort.x, ay = q.y - q.fort.y, d = Math.hypot(ax, ay);
  const x = q.fort.x + ax / d * range, y = q.fort.y + ay / d * range;
  w.balls.length = 0; w.drain();
  w.balls.push({ id: 1, x, y, z: 5.5, x0: x, y0: y, vx: -ax / d * 180, vy: -ay / d * 180, vz, g: 70, from: p.ship, ammo: AMMO.round, power: 1, falloff: 1 });
  const hp = q.hp;
  for (let i = 0; i < 600; i++) {
    w.updateBalls(1 / 60);
    const hit = w.drain().find((e) => e.t === 'hit');
    if (hit) return { ...hit, off: Math.hypot(hit.x - q.fort.x, hit.y - q.fort.y), shore: w.chart.dist(hit.x, hit.y), harm: hp - q.hp };
  }
  return null;
}

test('a ball that damages a fort stops at its walls, not short of them on the shore', () => {
  const { w, p } = world();
  const forts = w.places.filter((q) => q.hpMax > 0);
  assert.ok(forts.length >= 3);
  for (const q of forts) {
    for (const vz of [15, 18, 21]) {
      const hit = shoot(w, p, q, q.radius + 95, vz);
      assert.ok(hit, q.name);
      assert.equal(hit.site, q.id, `${q.name}: it struck the fort`);
      assert.ok(hit.harm > 0, `${q.name}: and hurt it`);
      assert.ok(hit.off <= q.radius && hit.off > q.radius * 0.9 - 6, `${q.name}: at its walls (${hit.off.toFixed(0)} px from its middle, of a radius of ${q.radius})`);
    }
  }
});

test('a ball that falls short of the walls does the fort no harm', () => {
  const { w, p } = world();
  for (const q of w.places.filter((o) => o.hpMax > 0)) {
    const hit = shoot(w, p, q, q.radius + 190);     // spent well before it gets there
    assert.ok(hit && !hit.site, q.name);
    assert.ok(hit.off > q.radius + 20, `${q.name}: it came down ${hit.off.toFixed(0)} px from its middle`);
    assert.equal(hit.harm, 0, `${q.name}: no damage from a ball that never reached it`);
    assert.equal(q.hp, q.hpMax);
  }
});

test('a ball too high passes over the walls, and one fired from the fort does not strike it', () => {
  const { w, p } = world();
  const q = w.places.find((o) => o.hpMax > 0);
  assert.equal(w.hitSite({ x: q.fort.x, y: q.fort.y, z: 20, from: p.ship, ammo: AMMO.round }), null);
  assert.equal(w.hitSite({ x: q.fort.x, y: q.fort.y, z: 5, from: p.ship, ammo: AMMO.round, fort: q }), null);
  assert.equal(q.hp, q.hpMax);
});

test('a village takes no harm from shot, but the ball lands among its houses, not on the beach before them', () => {
  const { w, p } = world();
  const q = w.places.find((o) => o.kind === 'village');
  const hit = shoot(w, p, q, q.radius + 95);
  assert.ok(hit);
  assert.equal(hit.k, 'land');
  assert.equal(hit.site, q.id);
  assert.ok(hit.off <= q.radius);
  assert.equal(hit.harm, 0);
});

test('away from any fort or village the land still stops a low ball at the shore', () => {
  const { w } = world();
  // a point on the shore far from every site: walk the coast for one
  let at = null;
  for (let y = 600; y < w.chart.frame.h - 600 && !at; y += 40) for (let x = 600; x < w.chart.frame.w - 600; x += 40) {
    const d = w.chart.dist(x, y);
    if (d > 20 && d < 40 && w.places.every((q) => Math.hypot(x - q.fort.x, y - q.fort.y) > q.radius + 200)) { at = [x, y]; break; }
  }
  assert.ok(at, 'somewhere on the coast');
  const [nx, ny] = w.chart.normal(at[0], at[1]);                // away from the land
  w.balls.length = 0; w.drain();
  w.balls.push({ id: 2, x: at[0], y: at[1], z: 5.5, x0: at[0], y0: at[1], vx: -nx * 180, vy: -ny * 180, vz: 18, g: 70, from: null, ammo: AMMO.round, power: 1 });
  let hit = null;
  for (let i = 0; i < 600 && !hit; i++) { w.updateBalls(1 / 60); hit = w.drain().find((e) => e.t === 'hit'); }
  assert.equal(hit.k, 'land');
  assert.ok(!hit.site);
  assert.ok(w.chart.dist(hit.x, hit.y) > -8, 'at the water\'s edge, not far inland');
});
