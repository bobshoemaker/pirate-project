// The chase guns are laid like a broadside, from where the captain points, but only within a narrow arc of ahead or
// astern: anywhere else the pointer trains the broadside as far round as it goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { AMMO } from '../src/damage.js';
import { aimAt, chaseAim, chaseLaunch, cleanAim, CHASE_ARC, TRAVERSE } from '../src/sim/guns.js';
import { emptyHold } from './loot-helper.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const atSea = (upgrades = ['chasers']) => {
  const p = emptyHold(w.join({ loadout: { cls: 'brig', battery: 'medium', upgrades } })); w.command(p.id, { c: 'exit' });
  const inv = p.profile.inventory; inv.cargo = { round_shot_1: 2 }; inv.layout.cargo = ['round_shot_1', 'round_shot_1'];
  Object.assign(p.ship, { heading: 0, speed: 0 });
  return p;
};
const point = (s, bearing, d = 300) => [s.x + Math.cos(s.heading + bearing) * d, s.y + Math.sin(s.heading + bearing) * d];

test('within its arc of ahead or astern the pointer lays a chase gun; outside it, the broadside', () => {
  const s = atSea().ship, round = AMMO.round;
  assert.equal(chaseAim(s, round, ...point(s, 0)).end, 1, 'dead ahead: the bow gun');
  assert.equal(chaseAim(s, round, ...point(s, Math.PI)).end, -1, 'dead astern: the stern gun');
  assert.ok(chaseAim(s, round, ...point(s, CHASE_ARC * 0.8)), 'a little off the bow');
  assert.equal(chaseAim(s, round, ...point(s, CHASE_ARC * 1.3)), null, 'past its arc');
  // the broadside still trains all the way round it can, its arc and the chase guns' far apart
  const b = aimAt(s, round, ...point(s, CHASE_ARC * 1.3));
  assert.equal(Math.abs(b.trav), TRAVERSE, 'the broadside at its limit');
  assert.ok(CHASE_ARC < Math.PI / 2 - TRAVERSE - 0.5, 'a wide gap between the two arcs');
});

test("a chase gun's ball comes down where the captain pointed", () => {
  const s = atSea().ship, round = AMMO.round;
  for (const [bearing, d] of [[0, 150], [0.15, 170], [Math.PI - 0.1, 120]]) {   // within reach (about 180 art px)
    const [tx, ty] = point(s, bearing, d), aim = chaseAim(s, round, tx, ty), L = chaseLaunch(s, aim.end, round, aim);
    const t = (L.vz + Math.sqrt(L.vz * L.vz + 2 * L.g * L.z)) / L.g;
    const err = Math.hypot(L.x + L.vx * t - tx, L.y + L.vy * t - ty);
    assert.ok(err < d * 0.15, `lands near the point (off by ${err.toFixed(1)})`);
  }
});

test('Space laid ahead fires only the bow gun, one ball; X fires the end given; without chase guns, nothing', () => {
  const p = atSea(), s = p.ship;
  const aim = cleanAim(chaseAim(s, AMMO.round, ...point(s, 0)));
  let before = w.pending.length;
  w.applyInput(p, { seq: 1, act: 'fire', aim });
  assert.equal(w.pending.length - before, 1); assert.equal(w.pending.at(-1).end, 1);
  assert.equal(p.profile.inventory.layout.cargo.filter(Boolean)[0], 'round_shot_1@23', 'one ball spent');
  assert.equal(s.reloadOf(1), 0, 'the broadside is still loaded');
  for (let i = 0; i < 10 / DT; i++) w.tick();
  before = w.pending.length;
  w.applyInput(p, { seq: 2, act: 'chase', end: -1 });
  assert.equal(w.pending.length - before, 1); assert.equal(w.pending.at(-1).end, -1);
  assert.equal(cleanAim({ end: 1, range: 100, trav: 3 }).trav, CHASE_ARC, 'a forged training is clamped');
  const q = atSea([]);
  before = w.pending.length;
  w.applyInput(q, { seq: 1, act: 'fire', aim: cleanAim(chaseAim(q.ship, AMMO.round, ...point(q.ship, 0))) });
  assert.equal(w.pending.length, before, 'no chase guns, no shot');
});
