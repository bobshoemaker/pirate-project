import test from 'node:test';
import assert from 'node:assert/strict';
import { Ship, STORE_USE } from '../src/sim/ship.js';
import { World } from '../src/sim/world.js';
import { crewQuality } from '../src/sim/boarding.js';
import { loseCrew, WOUND_SHARE } from '../src/damage.js';
import { ITEMS, CONSUMABLES, useBlocked, storeLoot, STORE_FINDS, STORE_CHANCE, iconFor } from '../src/sim/inventory.js';
import { TRADERS } from '../src/sim/traders.js';
import VIEWS from '../assets/inventory/views.js';
import { defaultLoadout } from '../src/ships.js';

const STORES = ['fire_buckets', 'canvas_bolt', 'surgeon_chest', 'spare_spar', 'grog', 'smoke_pots', 'tallow', 'powder_keg'];
const env = { wind: { angle: 0, x: 1, y: 0 }, depth: () => 100 };
const ship = (cls = 'brig') => { const s = new Ship(defaultLoadout(cls), 0, 0, 0); s.sail = 2; s.set = [1, 1]; return s; };
/** A stream of numbers that walks evenly over 0..1, so a share comes out as that share. */
const even = (n) => { let i = 0; return () => ((i++ * 0.618034) % 1 + 0.5 / n) % 1; };
const use = (s, id, home = false) => { const why = useBlocked(id, s, home); assert.equal(why, null, `${id}: ${why}`); return CONSUMABLES[id].apply(s); };

test('stores: each is a consumable with a picture of its own, sold by Inez, and found aboard some kind of ship', () => {
  const sold = TRADERS.inez.offers.map((o) => o.item);
  const found = Object.values(STORE_FINDS).flat();
  for (const id of STORES) {
    assert.equal(ITEMS[id].kind, 'consumable', id);
    assert.ok(CONSUMABLES[id], id);
    assert.equal(iconFor(id), id);
    assert.ok(VIEWS[id]?.flat && VIEWS[id]?.turned, `${id} has no picture`);
    assert.ok(sold.includes(id), `${id} is not sold`);
    assert.ok(found.includes(id), `${id} is never found`);
  }
  for (const k of Object.values(STORE_FINDS).flat()) assert.ok(STORES.includes(k));
});

test('stores found aboard: a little over a third of the time, one of what that kind of ship keeps', () => {
  assert.deepEqual(storeLoot('Merchant ship', STORE_CHANCE + 0.01, 0), {});
  assert.deepEqual(storeLoot('Merchant ship', 0.1, 0), { fire_buckets: 1 });
  assert.deepEqual(storeLoot('Pirate ship', 0.1, 0.99), { powder_keg: 1 });
  assert.deepEqual(storeLoot('Merchant ship', 0.1, 0.99), { tallow: 1 });
  assert.deepEqual(storeLoot('Pirate ship', 0.1, 0.3), { smoke_pots: 1 });
  assert.deepEqual(storeLoot('Someone else', 0.1, 0.5), { spare_spar: 1 });
});

test('wounded: every ship has some, a surgeon more, and only a surgeon sends them back at sea', () => {
  const plain = ship(), cut = ship();
  cut.stats.surgeon = 0.4;
  plain.crew = cut.crew = 200;
  loseCrew(plain, 100, even(100)); loseCrew(cut, 100, even(100));
  assert.equal(plain.crew, 100); assert.equal(cut.crew, 100);
  assert.ok(Math.abs(plain.wounded - 100 * WOUND_SHARE) <= 3, `plain ${plain.wounded}`);
  assert.ok(Math.abs(cut.wounded - 100 * (WOUND_SHARE + 0.4)) <= 3, `surgeon ${cut.wounded}`);
  // a minute and a half at sea: the surgeon's ship gets two back, the other none
  const a = ship(), b = ship();
  b.stats.surgeon = 0.4;
  for (const s of [a, b]) { s.crew = s.crewMax - 5; s.wounded = 5; }
  for (let t = 0; t < 91; t += 1 / 30) { a.repair(1 / 30, {}); b.repair(1 / 30, {}); }
  assert.equal(a.wounded, 5); assert.equal(a.crew, a.crewMax - 5);
  assert.ok(b.wounded <= 3 && b.crew >= b.crewMax - 3, `${b.wounded}`);
});

test('fire buckets: knock a fire down, wet the deck, and keep the hands busy', () => {
  const s = ship();
  assert.equal(useBlocked('fire_buckets', s), 'Nothing is burning');
  s.fire = 0.3;
  assert.equal(use(s, 'fire_buckets'), 'The buckets drowned the fire');
  assert.equal(s.fire, 0); assert.equal(s.douseLeft, STORE_USE.douse.time); assert.equal(s.mendCooldown, STORE_USE.mend);
  s.fire = 0.8;
  assert.equal(useBlocked('fire_buckets', s), 'The hands are still at the last job');
  const wet = s.fireTrend(); s.douseLeft = 0;
  assert.ok(wet < s.fireTrend() - 0.019, 'a wet deck puts a fire out faster');
  s.douseLeft = 5; s.mendCooldown = 0;
  use(s, 'fire_buckets');
  assert.ok(Math.abs(s.fire - (0.8 - STORE_USE.douse.out)) < 1e-9);
  // the timers run down at sea
  s.step(2, env, true); assert.ok(s.mendCooldown < STORE_USE.mend && s.douseLeft < STORE_USE.douse.time);
});

test('bolt of canvas, surgeon’s chest and spare spar mend what they say, one at a time', () => {
  const s = ship();
  assert.equal(useBlocked('canvas_bolt', s), 'The sails are sound');
  s.rigs[0].hp = 40; s.rigs[1].hp = 90;
  use(s, 'canvas_bolt');
  assert.equal(s.rigs[0].hp, 40 + STORE_USE.canvas); assert.equal(s.rigs[1].hp, 100);
  s.wounded = 6; s.crew = s.crewMax - 8;
  assert.equal(useBlocked('surgeon_chest', s), 'The hands are still at the last job');
  s.mendCooldown = 0;
  assert.equal(use(s, 'surgeon_chest'), '6 wounded back at the guns');
  assert.equal(s.wounded, 0); assert.equal(s.crew, s.crewMax - 2);
  s.mendCooldown = 0;
  assert.equal(useBlocked('surgeon_chest', s), 'No wounded aboard');
  assert.equal(useBlocked('spare_spar', s), 'No mast is down');
  const m = s.mastNames[0];
  s.felled[m] = true; s.masts[m] = 0; for (const r of s.rigs) if (r.mast === m) { r.felled = true; r.hp = 0; }
  s.wreck = { side: 1, t: 0 };
  assert.equal(useBlocked('spare_spar', s), 'Cut the wreckage away first');
  // the snapshot the ledger sees says the same
  assert.equal(useBlocked('spare_spar', s.state()), 'Cut the wreckage away first');
  s.wreck = null;
  assert.equal(use(s, 'spare_spar'), 'Jury mast rigged');
  assert.equal(s.felled[m], false); assert.equal(s.masts[m], 35);
  assert.ok(s.rigs.filter((r) => r.mast === m).every((r) => !r.felled && r.hp === 30));
});

test('the ledger reads the same reasons from a snapshot of her as the server does from the ship', () => {
  const s = ship();
  s.fire = 0.2; s.wounded = 2; s.rigs[0].hp = 50; s.grogLeft = 3;
  for (const id of Object.keys(CONSUMABLES)) for (const home of [false, true]) assert.equal(useBlocked(id, JSON.parse(JSON.stringify(s.state())), home), useBlocked(id, s, home), id);
});

test('grog: guns load and boarders fight a fifth better while it lasts; not at home', () => {
  const s = ship();
  assert.equal(useBlocked('grog', s, true), 'Save the grog for a fight');
  const q = crewQuality(s), load = s.loading;
  use(s, 'grog');
  assert.equal(useBlocked('grog', s), 'The grog is already served');
  assert.ok(Math.abs(s.loading - load * STORE_USE.grog.reload) < 1e-9);
  assert.ok(Math.abs(crewQuality(s) - q * STORE_USE.grog.board) < 1e-9);
  s.reloadPort = 10; s.step(1, env, true);
  assert.ok(Math.abs(s.reloadPort - (10 - s.loading)) < 0.05);
});

test('smoke pots: shot laid toward a ship in smoke scatters wider; shot laid elsewhere does not', () => {
  const a = ship(), b = ship(), c = ship();
  b.x = 300; c.x = -300;
  const w = { ships: new Map([[1, a], [2, b], [3, c]]) };
  const ahead = (dx, dy) => World.prototype.smokeAhead.call(w, a, a.x, a.y, dx, dy);
  assert.equal(ahead(1, 0), 1);
  assert.equal(useBlocked('smoke_pots', b, true), 'Smoke is for a fight at sea');
  use(b, 'smoke_pots');
  assert.equal(ahead(1, 0), STORE_USE.smoke.scatter);
  assert.equal(ahead(-1, 0), 1);
  assert.equal(ahead(0, 1), 1);
  b.x = STORE_USE.smoke.range + 50;
  assert.equal(ahead(1, 0), 1);
  assert.equal(useBlocked('smoke_pots', b), 'She is already in smoke');
});
