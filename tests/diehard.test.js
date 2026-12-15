// Die-hard merchantmen, who fight to the last, and balls gone astray between ships on the same side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { DT } from '../src/sim/ship.js';
import { DIEHARD_SHARE } from '../src/sim/ai.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false, closings: false };
function atSea() {
  const w = new Voyage('strait', polys, quiet);
  const p = w.join({ name: 'Anne', loadout: { cls: 'brig', battery: 'light', upgrades: [] } });
  p.ship.x += 300; p.ship.speed = 0; p.ship.sail = 0;
  return { w, p };
}
function npc(w, p, role, dx) {
  const m = w.spawnNpc(role);
  Object.assign(m, { x: p.ship.x + dx, y: p.ship.y, speed: 0, sail: 0 });
  m.ai.route = null; m.ai.patrol = { x: m.x, y: m.y };
  w.index();
  return m;
}

test('a die-hard merchantman never strikes: she runs out her guns and fights whoever fired on her', () => {
  assert.ok(DIEHARD_SHARE > 0.05 && DIEHARD_SHARE < 0.3, 'now and then, not often');
  const { w, p } = atSea();
  const m = npc(w, p, 'trader', 120);
  m.ai.diehard = true; m.hull = 30; m.crew = Math.floor(m.crewMax * 0.4);
  m.aggro = { by: p.ship.id, t: w.t };
  const said = [];
  for (let i = 0; i < 5 / DT; i++) { m.aggro.t = w.t; w.tick(); said.push(...w.drain().filter((e) => e.t === 'feed' && e.to === p.id).map((e) => e.text)); }
  assert.ok(!m.ai.struck, 'she would not strike, knocked about as she is');
  assert.ok(said.some((t) => /will not strike/.test(t)), 'the captain is told');
  assert.equal(said.filter((t) => /will not strike/.test(t)).length, 1, 'once');
  // another, beaten the same way, strikes as ever
  const o = npc(w, p, 'trader', -120);
  o.ai.diehard = false; o.hull = 30; o.aggro = { by: p.ship.id, t: w.t };
  w.tick();
  assert.ok(o.ai.struck);
});

test('a ball from a ship on her own side is no reason to turn on her; one from a captain is', () => {
  const { w, p } = atSea();
  const a = npc(w, p, 'navy', 400), b = npc(w, p, 'navy', 500), g = npc(w, p, 'trader', 600);
  w.struck(a, { from: b });
  assert.equal(a.aggro, null, 'her consort');
  assert.equal(a.lastHit.by, b.id, 'still the last to hit her');
  w.struck(g, { from: a });
  assert.equal(g.aggro, null, 'the merchantman she guards');
  assert.ok(!a.outlawUntil, 'and no outlaw for it');
  w.struck(a, { from: p.ship });
  assert.equal(a.aggro.by, p.ship.id, 'a captain who fires on her is her enemy');
});
