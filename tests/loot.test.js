import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME, LOOT_REACH } from '../src/sim/inventory.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
// a sloop at sea, hove to, her hold empty: .##. / #### / #### / .##.
const atSea = () => { const p = w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }); w.command(p.id, { c: 'exit' }); return p; };
const crate = (p, items, dx = 0) => { const id = w.nextCrate++; w.crates.set(id, { id, x: p.ship.x + dx, y: p.ship.y, value: 0, t0: w.t, source: 'Pirate ship', items }); return id; };
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const loot = (p, id) => w.me(p).nearbyLoot.find((c) => c.id === id);
const take = (p, crate, item, extra = {}) => w.command(p.id, { c: 'inventory', action: 'take', crate, item, ...extra });

test('loot is searched, hove to beside it, before anything in it can be seen or taken; nothing comes aboard by itself', () => {
  const p = atSea(), id = crate(p, { jewels: 1, repair: 1 });
  assert.deepEqual(loot(p, id), { id, source: 'Pirate ship', searched: false, items: null, left: null });
  take(p, id, 'repair'); assert.deepEqual(p.profile.inventory.cargo, {}, 'not before it is searched');
  ticks(2); assert.deepEqual(p.profile.inventory.cargo, {}, 'lying beside it does not bring it aboard');
  w.command(p.id, { c: 'search', id });
  assert.equal(loot(p, id).left, SEARCH_TIME);
  ticks(SEARCH_TIME / 2); assert.equal(loot(p, id).searched, false); assert.ok(loot(p, id).left > 0 && loot(p, id).left < SEARCH_TIME);
  ticks(SEARCH_TIME / 2 + 0.2);
  assert.deepEqual(loot(p, id), { id, source: 'Pirate ship', searched: true, items: { jewels: 1, repair: 1 }, left: null });
  assert.deepEqual(p.profile.inventory.cargo, {}, 'searching takes nothing');
});

test('a search is given up if she makes way or the loot is out of reach, and loot out of reach cannot be searched', () => {
  const p = atSea(), id = crate(p, { repair: 1 });
  w.command(p.id, { c: 'search', id }); assert.ok(p.search);
  p.ship.speed = 30; w.tick(); assert.equal(p.search, null); assert.equal(loot(p, id).searched, false);
  p.ship.speed = 0;
  const far = crate(p, { repair: 1 }, LOOT_REACH + 30);
  w.command(p.id, { c: 'search', id: far }); assert.equal(p.search, null);
  assert.equal(loot(p, far), undefined, 'loot out of reach is not listed');
});

test('each thing is taken into the cell it is dropped on, if it lies there in her hold; the last takes the loot away', () => {
  const p = atSea(), id = crate(p, { fruit: 1, battery_medium: 1, repair: 1 }), inv = p.profile.inventory;
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  take(p, id, 'repair', { to: 0 }); assert.equal(inv.cargo.repair, undefined, 'cell 0 is not in a sloop\'s hold');
  take(p, id, 'repair', { to: 7 }); assert.equal(inv.layout.cargo[7], 'repair');
  take(p, id, 'battery_medium', { to: 6 }); assert.equal(inv.cargo.battery_medium, undefined, 'would lie over the repair kit');
  take(p, id, 'battery_medium', { to: 9 }); assert.equal(inv.layout.cargo[9], 'battery_medium');
  take(p, id, 'fruit', { to: 2 }); assert.equal(inv.cargo.fruit, undefined, 'two across from cell 2 runs off her bow');
  take(p, id, 'fruit', { to: 4, turned: true }); assert.equal(inv.layout.cargo[4], 'fruit~');
  assert.equal(w.crates.has(id), false, 'emptied, it is gone');
  assert.deepEqual(inv.cargo, { repair: 1, battery_medium: 1, fruit: 1 });
});

test('something in the hold can be left in the loot to make room, and taken again', () => {
  const p = atSea(), inv = p.profile.inventory, id = crate(p, { jewels: 1 });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  take(p, id, 'jewels', { to: 5 }); assert.equal(w.crates.has(id), false);
  const id2 = crate(p, { pearls: 1 });
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id2, from: 5 }); assert.equal(inv.cargo.jewels, 1, 'not into loot she has not searched');
  w.command(p.id, { c: 'search', id: id2 }); ticks(SEARCH_TIME + 0.2);
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id2, from: 5 });
  assert.equal(inv.cargo.jewels, undefined); assert.deepEqual(w.crates.get(id2).items, { pearls: 1, jewels: 1 });
  take(p, id2, 'jewels', { to: 9 }); assert.equal(inv.layout.cargo[9], 'jewels');
});

test('another captain must search the loot for himself', () => {
  const p = atSea(), q = atSea(); q.ship.x = p.ship.x; q.ship.y = p.ship.y;
  const id = crate(p, { repair: 2 });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  assert.equal(loot(p, id).searched, true); assert.equal(loot(q, id).searched, false); assert.equal(loot(q, id).items, null);
  take(q, id, 'repair'); assert.equal(q.profile.inventory.cargo.repair, undefined);
});

test('loot to search is held alongside a ship hove to within reach; out of reach it drifts with the wind', () => {
  const p = atSea(), near = crate(p, { repair: 1 }, 30), far = crate(p, { repair: 1 }, LOOT_REACH + 40);
  const before = new Map(w.crates);
  w.crates = new Map([[near, w.crates.get(near)], [far, w.crates.get(far)]]);   // just these two, and no shore to sink them: updateCrates alone
  const wind = w.wind; w.wind = { ...wind, x: 3, y: 0 };
  const n0 = [w.crates.get(near).x, w.crates.get(near).y], f0 = w.crates.get(far).x;
  const chart = w.chart; w.chart = { dist: () => 99 };
  for (let i = 0; i < 30; i++) w.updateCrates(DT);
  assert.deepEqual([w.crates.get(near).x, w.crates.get(near).y], n0, 'held alongside');
  assert.ok(w.crates.get(far).x - f0 > 1, 'drifts off when nobody holds it');
  w.chart = chart; w.wind = wind; w.crates = before;
});
