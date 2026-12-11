// Captains in a fight with each other can't slip off the chart, and one who quits mid-fight leaves the ship for the other.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage, EXIT_TIME, ADRIFT_TIME } from '../src/sim/voyage.js';
import { ENGAGE_TIME } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { GOLD } from '../src/sim/inventory.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
const run = (w, seconds, each = () => {}) => { for (let i = 0; i < seconds / DT; i++) { each(); w.tick(); } };
const hold = (s, x, y) => { s.x = x; s.y = y; s.speed = 0; s.sail = 0; s.set = [0, 0]; };
const news = (w) => w.drain().filter((e) => e.t === 'news' || e.text).map((e) => e.text || e.line || JSON.stringify(e));

function two() {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const a = w.join({ name: 'Anne', gold: 100 }), b = w.join({ name: 'Bart', gold: 100 });
  for (const p of [a, b]) p.voyage.clear = true;
  return { w, a, b };
}

test('engage: a shot between captains engages both, for ENGAGE_TIME; a shot from anyone else does not', () => {
  const { w, a, b } = two();
  assert.equal(w.engaged(a.ship), false);
  w.struck(b.ship, { from: a.ship });
  assert.ok(w.engaged(a.ship) && w.engaged(b.ship));
  assert.equal(w.me(b).voyage.engaged, ENGAGE_TIME);
  run(w, ENGAGE_TIME + 1, () => { hold(a.ship, 3000, 3000); hold(b.ship, 3400, 3000); });
  assert.ok(!w.engaged(a.ship) && !w.engaged(b.ship));
  // a ship with no captain (an NPC) firing on a captain is a fight, but not one that holds her on the chart
  const npc = { id: 9999, owner: null, faction: 'none' };
  w.struck(b.ship, { from: npc });
  assert.equal(w.engaged(b.ship), false);
});

test('engage: no getting off the chart while engaged; once it is off her, the way out counts as before', () => {
  const { w, a, b } = two();
  const edge = w.edges[0];
  w.struck(a.ship, { from: b.ship });
  // she sits in the way out, under fire every few seconds: she never gets clear
  let t = 0;
  run(w, EXIT_TIME * 2, () => { hold(a.ship, edge.x, edge.y); hold(b.ship, 3400, 3000); if ((t += DT) > 4) { t = 0; w.struck(a.ship, { from: b.ship }); } });
  assert.equal(a.voyage.done, null);
  assert.ok(w.me(a).voyage.exit.blocked);
  // the shooting stops: after ENGAGE_TIME the count starts, and EXIT_TIME later she is clear
  run(w, ENGAGE_TIME + EXIT_TIME + 1, () => { if (!a.voyage.done) hold(a.ship, edge.x, edge.y); hold(b.ship, 3400, 3000); });
  assert.equal(a.voyage.done?.result, 'escaped');
});

test('engage: quitting mid-fight leaves the ship adrift, to be sunk for what she carried', () => {
  const { w, a, b } = two();
  a.profile.inventory.cargo = { silk: 2 };
  a.ship.cargo = 200;
  w.struck(a.ship, { from: b.ship });
  const s = a.ship;
  w.leave(a.id);
  assert.equal(a.profile.voyages.lost, 1, 'the voyage is lost to her captain');
  assert.deepEqual(a.profile.inventory.cargo, {}, 'and her goods with it');
  assert.ok(w.ships.get(s.id) === s && s.adrift && !s.owner, 'but the ship is still on the sea');
  assert.ok(news(w).some((l) => /quit the fight/.test(l)));
  // Bart sinks her: her goods and her plunder float in a crate for him to search, and the kill is his
  s.lastHit = { by: b.ship.id, t: w.t };
  s.founder(w.env);
  const wrecks = [...w.crates.values()];
  assert.equal(wrecks.length, 1, 'one crate, for a small ship');
  assert.equal(wrecks[0].items.silk, 2, 'her silk is in it');
  assert.ok(GOLD.some((id) => wrecks[0].items[id]), 'and her plunder, in coin');
  assert.equal(b.voyage.sunk, 1);
  run(w, 31);
  assert.ok(!w.ships.has(s.id), 'and she goes down');
  // her crate lies there as long as the voyage lasts, however long that is
  wrecks[0].t0 = w.t - 100000; w.tick();
  assert.ok(w.crates.has(wrecks[0].id), 'the crate is still there');
});

test('engage: left adrift long enough, she is given up and her cargo floats; out of a fight, quitting floats it at once', () => {
  const { w, a, b } = two();
  a.profile.inventory.cargo = { silk: 1 };
  w.struck(a.ship, { from: b.ship });
  const s = a.ship;
  w.leave(a.id);
  run(w, ADRIFT_TIME + 1, () => hold(b.ship, 3400, 3000));
  assert.ok(!w.ships.has(s.id));
  assert.ok([...w.crates.values()].some((c) => c.items?.silk === 1));

  const { w: w2, a: c } = two();
  c.profile.inventory.cargo = { pearls: 3 };
  const s2 = c.ship;
  w2.leave(c.id);
  assert.ok(!w2.ships.has(s2.id), 'no fight: she is gone at once');
  assert.ok([...w2.crates.values()].some((k) => k.items?.pearls === 3), 'and her goods float where she was');
});
