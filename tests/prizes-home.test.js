// A prize brought out of a voyage joins her captain's fleet with what is in her hold, and ships of the fleet can be sold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { World } from '../src/sim/world.js';
import { Ship } from '../src/sim/ship.js';
import { holdOf, lotsIn } from '../src/sim/plunder.js';
import { RANSOM, PRIZE_SALE } from '../src/sim/boarding.js';
import { FLEET_CAP, resaleValue, saleBlocked } from '../src/sim/fleet.js';
import { CLASSES, validLoadout } from '../src/ships.js';
import { isGold, entryLeft, entryId, occupiedSlots } from '../src/sim/inventory.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };

/** A captain on a voyage, and a ship of `loadout` following her as her prize, `prisoners` below, `coin` and goods aboard. */
function withPrize(loadout = { cls: 'trader', battery: 'light', upgrades: [] }, { prisoners = 6, coin = 300 } = {}) {
  const w = new Voyage('strait', polys, quiet);
  const p = w.join({ name: 'Anne', gold: 100 });
  const q = new Ship(loadout);
  q.x = p.ship.x + 80; q.y = p.ship.y; q.name = 'Good Hope';
  q.ai = { role: 'trader' }; q.cargo = coin;
  holdOf(q);                                   // her hold as it would be opened: goods by the loot table, and her coin
  Object.assign(q, { ai: { role: 'prize' }, prizeOf: p.id, held: true, hull: 30, crew: 5, captive: { prisoners, guard: 2, unrest: 0 } });
  w.ships.set(q.id, q);
  return { w, p, q };
}
const goodsOf = (q) => lotsIn(q.hold).filter((e) => !isGold(e));
const coinOf = (q) => lotsIn(q.hold).filter(isGold).reduce((n, e) => n + entryLeft(e), 0);

test('prizes home: a prize brought out joins the fleet, guns, damage, prize crew and hold as she was', () => {
  const { w, p, q } = withPrize({ cls: 'frigate', battery: 'medium', upgrades: ['locks'] });
  const goods = goodsOf(q), coin = coinOf(q), gold = p.profile.gold, owned = p.profile.fleet.owned.length;
  w.finish(p, 'escaped');
  const done = p.voyage.done, f = p.profile.fleet;
  assert.equal(f.owned.length, owned + 1);
  const v = f.owned.at(-1);
  assert.equal(done.prizes[0].kept, v.id);
  assert.equal(v.cls, 'frigate');
  assert.deepEqual(v.loadout, { cls: 'frigate', battery: 'medium', upgrades: ['locks'] }, 'she keeps her guns and fittings');
  assert.equal(v.condition.hull, 30);
  assert.equal(v.condition.crew, 5, 'a prize crew, to be made up at home');
  assert.equal(v.condition.held, false);
  // her goods are in her own hold, laid out cell by cell; her coin and the ransom came home as gold
  const laid = v.layout.filter(Boolean).map(entryId).sort();
  assert.deepEqual(laid, goods.map(entryId).sort());
  assert.equal(occupiedSlots(v.cargo), goods.reduce((n, e) => n + occupiedSlots({ [entryId(e)]: 1 }), 0));
  assert.equal(done.haul, coin + 6 * RANSOM);
  assert.equal(p.profile.gold, gold + done.haul);
  assert.equal(w.ships.has(q.id), false, 'she is off the sea');
});

test('prizes home: a merchantman is a ship a captain can own and sail', () => {
  const { w, p } = withPrize();
  w.finish(p, 'escaped');
  const v = p.profile.fleet.owned.at(-1);
  assert.equal(v.cls, 'trader');
  assert.ok(validLoadout(v.loadout), 'her loadout is one the yard will refit');
  // home, she can be picked and sailed as she came in
  const home = new World({ freeRoam: true, ...quiet }), q = home.join(JSON.parse(JSON.stringify(p.profile)));
  home.command(q.id, { c: 'inventory', action: 'selectShip', item: v.id });
  assert.equal(q.profile.fleet.activeId, v.id);
  assert.equal(q.ship.cls, 'trader');
  assert.equal(Math.round(q.ship.hull), 30);
  assert.equal(q.ship.held, false);
});

test('prizes home: with the fleet full she is sold, and all her goods go into the storehouse', () => {
  const { w, p, q } = withPrize(undefined, { prisoners: 4 });
  const f = p.profile.fleet;
  while (f.owned.length < FLEET_CAP) f.owned.push({ id: 'x' + f.owned.length, cls: 'sloop', loadout: { cls: 'sloop', battery: 'light', upgrades: [] }, cargo: {}, layout: [], condition: null });
  const goods = goodsOf(q), coin = coinOf(q);
  const stash = { ...p.profile.inventory.stash };
  w.finish(p, 'escaped');
  const done = p.voyage.done;
  assert.equal(f.owned.length, FLEET_CAP);
  assert.equal(done.prizes[0].kept, null);
  assert.equal(done.prizes[0].stored, goods.length);
  assert.equal(done.haul, coin + 4 * RANSOM + Math.round(PRIZE_SALE * CLASSES.trader.value));
  for (const e of goods) assert.ok((p.profile.inventory.stash[entryId(e)] || 0) > (stash[entryId(e)] || 0), `${entryId(e)} is in the storehouse`);
});

test('prizes home: a prize left behind, or a captain who does not get out, brings nothing home', () => {
  const far = withPrize();
  far.q.x += 5000;
  const owned = far.p.profile.fleet.owned.length;
  far.w.finish(far.p, 'escaped');
  assert.equal(far.p.voyage.done.prizes.length, 0);
  assert.equal(far.p.profile.fleet.owned.length, owned);
  const sunk = withPrize();
  sunk.w.finish(sunk.p, 'sunk');
  assert.equal(sunk.p.voyage.done.prizes.length, 0);
  assert.equal(sunk.p.profile.fleet.owned.length, 0);
});

test('fleet: a ship is sold for half her price, her fittings and hold to the storehouse', () => {
  const w = new World({ freeRoam: true, ...quiet }), p = w.join({ name: 'Anne' });
  const cmd = (action, item) => w.command(p.id, { c: 'inventory', action, item, trader: 'elias' });
  p.profile.gold = 20000;
  cmd('ship', 'sloop');
  const v = p.profile.fleet.owned.at(-1);
  v.loadout = { cls: 'sloop', battery: 'medium', upgrades: ['locks'] };
  v.cargo = { repair: 2, coin: 1 }; v.layout = ['repair', 'repair', 'coin@40'];
  const gold = p.profile.gold, stash = { ...p.profile.inventory.stash };
  assert.equal(saleBlocked(p.profile, 'starter'), 'The beginner boat is not for sale');
  assert.equal(saleBlocked(p.profile, p.profile.fleet.activeId), p.profile.fleet.activeId === 'starter' ? 'The beginner boat is not for sale' : 'Select another vessel before selling this one');
  cmd('sellShip', v.id);
  assert.equal(p.profile.fleet.owned.includes(v), false);
  assert.equal(p.profile.gold, gold + resaleValue('sloop') + 40, 'half her price, and the coin aboard her');
  assert.equal(resaleValue('sloop'), CLASSES.sloop.value / 2);
  assert.equal(p.profile.inventory.stash.repair, (stash.repair || 0) + 2);
  assert.equal(p.profile.inventory.stash.battery_medium, (stash.battery_medium || 0) + 1);
  assert.equal(p.profile.inventory.stash.upgrade_locks, (stash.upgrade_locks || 0) + 1);
  // the ship she is sailing cannot be sold
  cmd('ship', 'sloop');
  const s = p.profile.fleet.owned.at(-1);
  cmd('selectShip', s.id);
  const before = p.profile.fleet.owned.length;
  cmd('sellShip', s.id);
  assert.equal(p.profile.fleet.owned.length, before);
});
