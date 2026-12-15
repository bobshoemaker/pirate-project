// Trade goods: each wanted by one trader at the hideout, Old Tom fencing the rest, and where each is found.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { ITEMS, GOODS_FINDS, goodsLoot, cargoLoot, iconFor, initInventory } from '../src/sim/inventory.js';
import { GOOD_BUYERS, TRADERS, ownerOf, buys, sellPrice, goodsOf, FENCE } from '../src/sim/traders.js';
import { exploreFind } from '../src/sim/settlements.js';
import { Voyage, TREASURE_HOLD, SITE_GOODS } from '../src/sim/voyage.js';
import { World } from '../src/sim/world.js';
import polys from '../assets/maps/strait.js';

const GOODS = Object.keys(ITEMS).filter((id) => ITEMS[id].kind === 'loot' && !ITEMS[id].rare);      // rare finds: tests/rares.test.js

test('every trade good has the one trader who wants it, and a picture of its own', () => {
  assert.deepEqual(GOODS.sort(), Object.keys(GOOD_BUYERS).sort(), 'no good without a buyer, no buyer for a good that is not');
  for (const id of GOODS) {
    assert.ok(TRADERS[ownerOf(id)], id);
    assert.ok(existsSync(new URL(`../assets/inventory/${iconFor(id)}.png`, import.meta.url)), `${id}: ${iconFor(id)}.png`);
  }
  // each picture is its own: no two goods share one
  assert.equal(new Set(GOODS.map(iconFor)).size, GOODS.length);
  // every trader wants something
  for (const t of Object.keys(TRADERS)) assert.ok(goodsOf(t).length >= 2, t);
  // there is no Plunder any more
  assert.equal(ITEMS.treasure, undefined);
});

test('the trader who wants a good pays its full price, more as they trust you; Old Tom fences the rest for less', () => {
  const none = {};
  assert.equal(sellPrice('mahogany', none), ITEMS.mahogany.price);
  assert.equal(sellPrice('mahogany', { mara: { completed: ['mara_1'] } }), Math.floor(ITEMS.mahogany.price * 1.1));
  assert.equal(sellPrice('mahogany', { tom: { completed: ['tom_1', 'tom_2'] } }), ITEMS.mahogany.price, 'Tom’s trust does nothing for Mara’s goods');
  assert.equal(sellPrice('mahogany', none, 'tom'), Math.floor(ITEMS.mahogany.price * FENCE));
  for (const id of GOODS) {
    assert.ok(buys(ownerOf(id), id) && buys('tom', id), id);
    for (const t of Object.keys(TRADERS)) if (t !== ownerOf(id) && t !== 'tom') assert.equal(buys(t, id), false, `${t} ${id}`);
  }
});

test('selling at the hideout: to the trader who wants it, or fenced to Tom, and to nobody else', () => {
  const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } }), p = w.join({ gold: 0 });
  const sell = (item, trader, qty = 1) => w.command(p.id, { c: 'inventory', action: 'sell', item, trader, qty });
  p.profile.inventory.stash.rum = 3;
  sell('rum', 'mara');
  assert.equal(p.profile.gold, 0, 'Mara does not deal in rum');
  sell('rum', 'nessa');
  assert.equal(p.profile.gold, ITEMS.rum.price);
  sell('rum', 'tom', 2);
  assert.equal(p.profile.gold, ITEMS.rum.price + 2 * Math.floor(ITEMS.rum.price * FENCE));
  assert.equal(p.profile.inventory.stash.rum, undefined);
});

test('a captain who still had Plunder is paid it in gold', () => {
  const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
  const profile = { gold: 10, loadout: { cls: 'sloop', battery: 'light', upgrades: [] }, inventory: { version: 3, stash: { treasure: 250, repair: 1 }, cargo: { treasure: 40 }, layout: { stash: ['treasure', 'repair'], cargo: ['treasure'] }, ships: ['sloop'], shotGiven: true, swivelShotGiven: true, legacyStorageMigrated: true } };
  initInventory(profile);
  assert.equal(profile.gold, 300);
  assert.equal(profile.inventory.stash.treasure, undefined);
  assert.equal(profile.inventory.cargo.treasure, undefined);
  assert.ok(!profile.inventory.layout.stash.includes('treasure') && !profile.inventory.layout.cargo.includes('treasure'));
  const p = w.join(profile);
  assert.equal(p.profile.gold, 300);
  assert.equal(p.profile.inventory.stash.repair, 1);
});

test('where the goods are found: ships by their kind, places ashore by theirs, the treasure galleon', () => {
  // ships and wrecks: each kind its own goods, and a merchantman most often some
  const seen = {};
  for (const [source, f] of Object.entries(GOODS_FINDS)) {
    let some = 0;
    for (let i = 0; i < 2000; i++) {
      const bag = goodsLoot(source);
      if (Object.keys(bag).length) some++;
      for (const id of Object.keys(bag)) { assert.ok(f.goods.includes(id), `${source}: ${id}`); (seen[id] ||= new Set()).add(source); }
    }
    assert.ok(Math.abs(some / 2000 - f.chance) < 0.05, `${source}: ${some / 2000}`);
  }
  // and they come aboard with the rest of her cargo
  let found = 0;
  for (let i = 0; i < 200; i++) found += Object.keys(cargoLoot('Merchant ship')).filter((id) => ITEMS[id].kind === 'loot' && GOODS_FINDS['Merchant ship'].goods.includes(id)).length;
  assert.ok(found > 100);
  // ashore: a party exploring finds what the place has
  const town = { kind: 'town', name: 'T' }, village = { kind: 'village', name: 'V' }, s = { crew: 10, crewMax: 10, wounded: 0 };
  for (const [q, want] of [[town, ['tobacco', 'indigo', 'rum']], [village, ['sugar', 'cacao', 'mahogany']]]) {
    for (const id of want) {
      const r = exploreFind(q, s, 0.1, (a) => (a.includes(id) ? id : a[0]));
      assert.deepEqual(r.items, { [id]: 1 });
    }
  }
  for (const k of Object.values(SITE_GOODS)) for (const id of k.goods) (seen[id] ||= new Set()).add('raid');
  for (const id of Object.keys(TREASURE_HOLD)) (seen[id] ||= new Set()).add('treasure');
  assert.ok(seen.silver.has('raid') && seen.silver.has('treasure'), 'silver: forts and the treasure galleon');
  // every new good turns up somewhere at sea or ashore
  for (const id of ['mahogany', 'pine_tar', 'sugar', 'indigo', 'cacao', 'rum', 'tobacco', 'silver']) assert.ok(seen[id]?.size, id);
  // the galleon's hold is worth about what it was
  const worth = Object.entries(TREASURE_HOLD).reduce((n, [id, k]) => n + ITEMS[id].price * k, 0);
  assert.ok(worth > 1900 && worth < 2400, `${worth}`);
});

test('a fort carried by a landing party gives up silver from its strongroom, paid for out of its plunder', () => {
  const w = new Voyage('strait', polys, { npcs: { trader: 0, navy: 0, raider: 0 }, weather: false });
  const p = w.join({ name: 'T', gold: 0, loadout: { cls: 'galleon', battery: 'light', upgrades: [] } });
  const q = w.places.find((o) => o.kind === 'fort');
  assert.ok(q, 'the strait has a fort');
  q.hp = 0; q.loot = 600;
  const s = p.ship;
  p.profile.inventory.cargo = {}; p.profile.inventory.layout.cargo = [];
  s.x = q.x; s.y = q.y; s.speed = 0; s.sail = 0; s.set = [0, 0];
  p.voyage.landing = { site: q.id, t: q.storm, clock: 99 };
  w.drain();
  w.updateLanding(p);
  assert.equal(p.profile.inventory.cargo.silver, 1);
  const text = w.drain().filter((e) => e.to === p.id && e.text).map((e) => e.text).join(' ');
  assert.match(text, /carry off silver bars(, [^,]+)? and \d+ gold/);
  assert.ok(q.loot < 1, 'the rest came off as coin');
});
