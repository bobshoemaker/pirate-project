import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME, LOOT_REACH, GOLD, entryId, entryLeft } from '../src/sim/inventory.js';
import { TRADER_COIN, SUNK_LOSS } from '../src/sim/plunder.js';
import { emptyHold } from './loot-helper.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
// a sloop at sea, hove to, her hold empty: .##. / #### / #### / .##.
const atSea = () => { const p = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } })); w.command(p.id, { c: 'exit' }); return p; };
const crate = (p, items, dx = 0) => { const id = w.nextCrate++; w.crates.set(id, { id, x: p.ship.x + dx, y: p.ship.y, value: 0, t0: w.t, source: 'Pirate ship', items }); return id; };
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const loot = (p, id) => w.me(p).nearbyLoot.find((c) => c.id === id);
const take = (p, crate, item, extra = {}) => w.command(p.id, { c: 'inventory', action: 'take', crate, item, ...extra });

test('loot is searched, hove to beside it, before anything in it can be seen or taken; nothing comes aboard by itself', () => {
  const p = atSea(), id = crate(p, { jewels: 1, repair: 1 });
  assert.deepEqual(loot(p, id), { id, source: 'Pirate ship', searched: false, items: null, box: null, left: null });
  take(p, id, 'repair'); assert.deepEqual(p.profile.inventory.cargo, {}, 'not before it is searched');
  ticks(2); assert.deepEqual(p.profile.inventory.cargo, {}, 'lying beside it does not bring it aboard');
  w.command(p.id, { c: 'search', id });
  assert.equal(loot(p, id).left, SEARCH_TIME);
  ticks(SEARCH_TIME / 2); assert.equal(loot(p, id).searched, false); assert.ok(loot(p, id).left > 0 && loot(p, id).left < SEARCH_TIME);
  ticks(SEARCH_TIME / 2 + 0.2);
  const { box, ...seen } = loot(p, id);
  assert.deepEqual(seen, { id, source: 'Pirate ship', searched: true, items: { jewels: 1, repair: 1 }, left: null });
  assert.equal(box.size, 10, 'its box: two rows of five');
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

test('the box is a fixed size: taking things out leaves gaps where they lay, and nothing else moves or shrinks', () => {
  const p = atSea(), id = crate(p, { jewels: 1, battery_heavy: 1, fruit: 2, boost: 1, pearls: 1, upgrade_copper: 1 }), inv = p.profile.inventory;
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  const first = loot(p, id).box, size = first.size, layout = [...first.layout];
  assert.ok(size >= 10 && size % 5 === 0, 'whole rows of five');
  // take the necklace from where it lies, into the hold
  const at = layout.indexOf('jewels');
  take(p, id, 'jewels', { from: at });
  assert.equal(inv.cargo.jewels, 1);
  const after = loot(p, id).box;
  assert.equal(after.size, size, 'the box is no smaller');
  assert.equal(after.layout[at] ?? null, null, 'its cells are empty');
  layout.forEach((e, i) => { if (e && e !== 'jewels') assert.equal(after.layout[i], e, `${e} stays at ${i}`); });
});

test('what is left in the box goes where it is dropped (refused there if it does not fit), or the first clear space; a full box takes nothing more', () => {
  const p = atSea(), id = crate(p, { repair: 1 }), inv = p.profile.inventory;
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  inv.cargo = { boost: 1 }; inv.layout.cargo = [null, 'boost'];
  const repairAt = loot(p, id).box.layout.indexOf('repair');
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: 7 });
  assert.equal(inv.cargo.boost, undefined); assert.equal(loot(p, id).box.layout[7], 'boost', 'where it was dropped');
  assert.equal(loot(p, id).box.layout[repairAt], 'repair', 'nothing else moved');
  // dropped where it does not fit, it stays in the hold rather than turning up somewhere else in the box
  inv.cargo = { fruit: 1 }; inv.layout.cargo = [null, 'fruit'];
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: 6 });
  assert.equal(inv.cargo.fruit, 1, 'fruit is two wide: cells 6 and 7, and 7 is taken');
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: 4 });
  assert.equal(inv.cargo.fruit, 1, 'nor over the edge of the box');
  const lay = loot(p, id).box.layout, two = [0, 1, 2, 3, 5, 6, 7, 8].find((i) => !lay[i] && !lay[i + 1]);
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: two });
  assert.equal(loot(p, id).box.layout[two], 'fruit', 'two clear cells: in it goes');
  // fill every other cell of the box: then nothing more goes in
  const c = w.crates.get(id);
  c.items = { repair: 1, boost: 1, pearls: 8 }; c.box.layout = [];
  for (let i = 0; i < 10; i++) c.box.layout[i] = i === repairAt ? 'repair' : i === 7 ? 'boost' : 'pearls';
  inv.cargo = { pearls: 1 }; inv.layout.cargo = ['pearls'];
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 0 });
  assert.equal(inv.cargo.pearls, 1, 'no room left in the box'); assert.equal(loot(p, id).box.size, 10);
});

test('things in the box can be moved about in it, turned, and swapped; never over the edge or onto each other', () => {
  const p = atSea(), id = crate(p, { fruit: 1, repair: 1, boost: 1 });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  const arrange = (extra) => w.command(p.id, { c: 'inventory', action: 'arrange', crate: id, ...extra });
  const box = () => loot(p, id).box;
  const at = (e) => box().layout.indexOf(e);
  // the fruit (2x1) to the bottom row's right-hand end
  arrange({ from: at('fruit'), to: 8 });
  assert.equal(box().layout[8], 'fruit');
  // turned upright where it lies: 1x2 at 8 would run off the bottom, so it stays as it was
  arrange({ from: 8, to: 8, turned: true });
  assert.equal(box().layout[8], 'fruit', 'not turned off the edge');
  arrange({ from: 8, to: 4, turned: true });
  assert.equal(box().layout[4], 'fruit~', 'turned upright at the top right');
  // the stimulant onto the kit: they change places
  const r = at('repair'), b = at('boost');
  arrange({ from: b, to: r });
  assert.equal(box().layout[r], 'boost'); assert.equal(box().layout[b], 'repair');
  // onto the fruit's lower cell: no room for a swap that would overlap, so nothing moves
  const before = [...box().layout];
  arrange({ from: r, to: 9 });
  assert.deepEqual(box().layout, before);
  // over the edge of the box
  arrange({ from: r, to: 10 }); assert.deepEqual(box().layout, before);
  assert.equal(box().size, 10); assert.deepEqual(loot(p, id).items, { fruit: 1, repair: 1, boost: 1 }, 'nothing gained or lost');
  // and what was moved is what is taken: the fruit, turned, comes aboard
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'fruit', from: 4 });
  assert.equal(p.profile.inventory.cargo.fruit, 1); assert.equal(box().layout[4] ?? null, null);
});

test('something turned as it is carried back into the box goes in turned, where only the turned shape fits', () => {
  const p = atSea(), id = crate(p, { pearls: 8 }), inv = p.profile.inventory;
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  // every cell full but the right-hand column: only something one wide and two high goes in
  const c = w.crates.get(id); c.box = { size: 10, layout: [] };
  for (let i = 0; i < 10; i++) if (i % 5 !== 4) c.box.layout[i] = 'pearls';
  inv.cargo = { planks_1: 1 }; inv.layout.cargo = [null, 'planks_1'];
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: 4, turned: false });
  assert.equal(inv.cargo.planks_1, 1, 'lying flat it does not fit');
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: 4, turned: true });
  assert.equal(inv.cargo.planks_1, undefined, 'turned upright it goes in');
  assert.equal(loot(p, id).box.layout[4], 'planks_1~', 'and stays turned');
  // a thing stowed turned in the hold and carried back flat goes in flat
  c.items = { pearls: 8 }; c.box = { size: 10, layout: [] };
  for (let i = 0; i < 10; i++) if (i < 3 || i >= 5 && i < 10) c.box.layout[i] = 'pearls';
  inv.cargo = { planks_1: 1 }; inv.layout.cargo = [null, 'planks_1~'];
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1, to: 3, turned: false });
  assert.equal(loot(p, id).box.layout[3], 'planks_1');
});

test('a ship sunk leaves her crates where she went down, everything she carried in them, her coin in piles; they do not drift', () => {
  const p = atSea(), s = p.ship, inv = p.profile.inventory;
  // a brig of a merchantman alongside, laden, sent to the bottom
  const before = new Set(w.crates.keys());
  const ship = [...w.ships.values()].find((o) => o !== s) || s;
  const victim = Object.create(Object.getPrototypeOf(ship)); Object.assign(victim, ship, { id: 9999, cls: 'brig', owner: null, adrift: null, hold: null, wrecked: false, ai: { role: 'trader' }, cargo: 400, x: s.x + 20, y: s.y });
  w.onSinking(victim);
  const made = [...w.crates.values()].filter((c) => !before.has(c.id));
  assert.equal(made.length, 2, 'a brig leaves two crates');
  for (const c of made) {
    assert.equal(c.source, 'Merchant ship');
    assert.ok(Object.keys(c.items).length, 'none of them empty');
    assert.ok(Math.hypot(c.x - victim.x, c.y - victim.y) < 40, 'round where she went down');
  }
  // her coin: a merchant's wealth is part coin (TRADER_COIN), and a share of it goes down with her (SUNK_LOSS)
  const coin = made.flatMap((c) => c.box.layout).reduce((n, e) => n + (e && GOLD.includes(entryId(e)) ? entryLeft(e) : 0), 0);
  assert.equal(coin, Math.round(Math.round(400 * TRADER_COIN) * (1 - SUNK_LOSS)));
  const at = made.map((c) => [c.x, c.y]);
  w.wind.x = 30; w.wind.y = 0; ticks(5);
  assert.deepEqual(made.map((c) => [c.x, c.y]), at, 'they lie where she went down');
  // searched, nothing comes aboard by itself; a pile of coin is dragged into the hold like anything else
  const c = made.find((k) => GOLD.some((id) => k.items[id]));
  w.command(p.id, { c: 'search', id: c.id }); ticks(SEARCH_TIME + 0.2);
  assert.deepEqual(inv.cargo, {}, 'searching takes nothing');
  const from = loot(p, c.id).box.layout.findIndex((e) => e && GOLD.includes(entryId(e))), pile = loot(p, c.id).box.layout[from];
  take(p, c.id, entryId(pile), { from });
  assert.equal(inv.cargo[entryId(pile)], 1, 'the pile is in her hold');
  assert.ok(inv.layout.cargo.includes(pile), 'with as much coin in it as there was');
});

test("a captain sunk leaves what was in her hold in her wreck, for another to search and take, lots as spent as they were", () => {
  const a = atSea(), b = atSea();
  a.ship.x = b.ship.x + 15; a.ship.y = b.ship.y;
  const inv = a.profile.inventory;
  inv.cargo = { round_shot_1: 1, repair: 1 }; inv.layout.cargo = [null, 'round_shot_1@17', null, null, null, 'repair'];
  const before = new Set(w.crates.keys());
  a.ship.sinking = true; w.onSinking(a.ship);
  assert.deepEqual(inv.cargo, {}, 'she has lost it');
  const made = [...w.crates.values()].filter((c) => !before.has(c.id));
  assert.equal(made.length, 1, 'one wreck');
  const c = made[0];
  assert.deepEqual(c.items, { round_shot_1: 1, repair: 1 });
  w.command(b.id, { c: 'search', id: c.id }); ticks(SEARCH_TIME + 0.2);
  const box = loot(b, c.id).box.layout, at = box.findIndex((e) => e?.startsWith('round_shot_1'));
  assert.equal(box[at], 'round_shot_1@17', 'the lot is no fuller for going down');
  take(b, c.id, 'round_shot_1', { index: at });
  assert.deepEqual(b.profile.inventory.cargo, { round_shot_1: 1 });
  assert.ok(b.profile.inventory.layout.cargo.includes('round_shot_1@17'), 'taken aboard with 17 in it');
});

test('every ship that sinks leaves a wreck crate, even empty; a wreck picked clean stays, and only a search shows it', () => {
  const a = atSea(), b = atSea();
  const victim = atSea(), before = new Set(w.crates.keys());
  victim.ship.x = a.ship.x + 20; victim.ship.y = a.ship.y; victim.ship.cargo = 0;
  victim.ship.sinking = true; w.onSinking(victim.ship); w.onSinking(victim.ship);
  const left = [...w.crates.values()].filter((c) => !before.has(c.id));
  assert.equal(left.length, 1, 'nothing in her, and still one crate where she went down, once');
  assert.deepEqual(left[0].items, {}); assert.ok(left[0].wreck);
  ticks(1); assert.ok(w.crates.has(left[0].id), 'an empty wreck lies there');
  // a wreck's crate emptied stays
  const id = crate(a, { repair: 1 }); w.crates.get(id).wreck = true;
  w.command(a.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  take(a, id, 'repair');
  assert.deepEqual(a.profile.inventory.cargo, { repair: 1 });
  ticks(1); assert.ok(w.crates.has(id), 'emptied, the wreck stays');
  // another captain sees nothing in it till she searches it, and then that it is empty
  b.ship.x = a.ship.x; b.ship.y = a.ship.y; b.ship.speed = 0;
  assert.equal(loot(b, id).items, null, 'not searched: nothing known');
  w.command(b.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  assert.deepEqual(loot(b, id).items, {}, 'searched: picked clean');
  // a crate adrift (not a wreck) emptied is gone
  const adrift = crate(a, { repair: 1 });
  w.command(a.id, { c: 'search', id: adrift }); ticks(SEARCH_TIME + 0.2);
  take(a, adrift, 'repair');
  assert.ok(!w.crates.has(adrift), 'emptied adrift, the crate is gone');
});

test('a lot in the loot box can have some split off into the box, once searched', () => {
  const p = atSea(), id = crate(p, { round_shot_1: 1 });
  const split = (n, index = 0) => w.command(p.id, { c: 'inventory', action: 'split', bag: 'loot', crate: id, index, n });
  split(10); assert.equal(loot(p, id).box, null, 'not before it is searched');
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  const at = loot(p, id).box.layout.indexOf('round_shot_1');
  split(24, at); split(0, at); assert.equal(loot(p, id).box.layout[at], 'round_shot_1', 'between 1 and one fewer than there are');
  split(10, at);
  const box = loot(p, id).box.layout;
  assert.equal(box[at], 'round_shot_1@14');
  assert.ok(box.includes('round_shot_1@10'), 'ten in a lot of their own');
  assert.deepEqual(loot(p, id).items, { round_shot_1: 2 });
  take(p, id, 'round_shot_1', { from: box.indexOf('round_shot_1@10') });
  assert.ok(p.profile.inventory.layout.cargo.includes('round_shot_1@10'), 'and taken aboard as it is');
});

test('lots are put together in the loot box, and between it and the hold, as much as there is room for', () => {
  const p = atSea(), inv = p.profile.inventory, id = crate(p, { round_shot_1: 1 });
  const merge = (m) => w.command(p.id, { c: 'inventory', action: 'merge', crate: id, ...m });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  // in the box: twenty into fourteen of twenty-four, ten go in, ten are left
  const box = () => loot(p, id).box.layout, at = box().indexOf('round_shot_1');
  w.command(p.id, { c: 'inventory', action: 'split', bag: 'loot', crate: id, index: at, n: 4 });
  w.command(p.id, { c: 'inventory', action: 'split', bag: 'loot', crate: id, index: at, n: 6 });
  const fourteen = at, four = box().indexOf('round_shot_1@4'), six = box().indexOf('round_shot_1@6');
  merge({ bag: 'loot', from: four, to: fourteen });
  assert.equal(box()[fourteen], 'round_shot_1@18'); assert.equal(box()[four] ?? null, null, 'the lot emptied is gone');
  assert.deepEqual(loot(p, id).items, { round_shot_1: 2 });
  // from the hold into the box: 20 into 18, six go in and the rest stays aboard
  inv.layout.cargo = [null, 'round_shot_1@20']; inv.cargo = { round_shot_1: 1 };
  merge({ bag: 'cargo', into: 'loot', from: 1, to: fourteen });
  assert.equal(box()[fourteen], 'round_shot_1'); assert.equal(inv.layout.cargo[1], 'round_shot_1@14');
  // from the box into the hold: all of it goes, and the box is short a lot
  merge({ bag: 'loot', into: 'cargo', from: six, to: 1 });
  assert.equal(inv.layout.cargo[1], 'round_shot_1@20'); assert.equal(box()[six] ?? null, null);
  assert.deepEqual(loot(p, id).items, { round_shot_1: 1 }); assert.deepEqual(inv.cargo, { round_shot_1: 1 });
  // the last of a crate taken by putting it into a lot aboard: the crate is gone
  merge({ bag: 'loot', into: 'cargo', from: fourteen, to: 1 });
  assert.equal(inv.layout.cargo[1], 'round_shot_1'); assert.equal(box()[fourteen], 'round_shot_1@20');
  inv.layout.cargo[1] = 'round_shot_1@4';
  merge({ bag: 'loot', into: 'cargo', from: fourteen, to: 1 });
  assert.equal(inv.layout.cargo[1], 'round_shot_1'); assert.equal(w.crates.has(id), false);
  // nor to the storehouse from the sea
  inv.stash = { round_shot_1: 1 }; inv.layout.stash = ['round_shot_1@2'];
  merge({ bag: 'cargo', into: 'stash', from: 1, to: 0 }); assert.equal(inv.layout.stash[0], 'round_shot_1@2');
});

test('loot she has searched stays searched: coming back to it, it opens at once, with no second search', () => {
  const p = atSea(), id = crate(p, { jewels: 1, repair: 1 });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  assert.equal(loot(p, id).searched, true);
  const { x, y } = p.ship;
  p.ship.x += LOOT_REACH * 3; ticks(0.5); assert.equal(loot(p, id), undefined, 'out of reach');
  p.ship.x = x; p.ship.y = y; p.ship.speed = 0;
  w.command(p.id, { c: 'search', id });
  assert.equal(p.search, null, 'no search is started'); assert.equal(loot(p, id).searched, true); assert.equal(loot(p, id).left, null);
  take(p, id, 'repair'); assert.equal(p.profile.inventory.cargo.repair, 1, 'and what is in it can be taken straight away');
});

test('something thrown overboard floats beside her in a crate of her jetsam, for anyone to search and take', () => {
  const p = atSea(), q = atSea(), inv = p.profile.inventory;
  q.ship.x = p.ship.x + 10; q.ship.y = p.ship.y;
  const before = new Set(w.crates.keys());
  inv.cargo = { round_shot_1: 1, repair: 1 }; inv.layout.cargo = [null, 'round_shot_1@9', null, null, null, 'repair'];
  w.command(p.id, { c: 'inventory', action: 'overboard', from: 1 });
  assert.deepEqual(inv.cargo, { repair: 1 }); assert.equal(inv.layout.cargo[1], null);
  const made = [...w.crates.values()].filter((c) => !before.has(c.id));
  assert.equal(made.length, 1, 'one crate'); const c = made[0];
  assert.ok(Math.hypot(c.x - p.ship.x, c.y - p.ship.y) < LOOT_REACH, 'beside her');
  assert.equal(loot(p, c.id).searched, true, 'she knows what she threw in');
  assert.ok(loot(p, c.id).box.layout.includes('round_shot_1@9'), 'as it was, with what was left in the lot');
  // the next thing goes into the same crate while it is in reach
  w.command(p.id, { c: 'inventory', action: 'overboard', from: 5 });
  assert.deepEqual(inv.cargo, {}); assert.equal([...w.crates.values()].filter((k) => !before.has(k.id)).length, 1);
  assert.deepEqual(c.items, { round_shot_1: 1, repair: 1 });
  // another captain must search it before taking from it
  assert.equal(loot(q, c.id).searched, false);
  w.command(q.id, { c: 'search', id: c.id }); ticks(SEARCH_TIME + 0.2);
  take(q, c.id, 'repair'); take(q, c.id, 'round_shot_1');
  assert.deepEqual(q.profile.inventory.cargo, { repair: 1, round_shot_1: 1 });
  assert.ok(q.profile.inventory.layout.cargo.includes('round_shot_1@9'));
  assert.equal(w.crates.has(c.id), false, 'emptied, it is gone');
  // not at home, and not what is not in the hold
  w.command(p.id, { c: 'inventory', action: 'overboard', from: 1 }); assert.equal([...w.crates.values()].filter((k) => !before.has(k.id)).length, 0);
});

test('a fitting in searched loot goes straight onto her at sea; what it replaces goes into the hold, and a refused fit leaves it in the box', async () => {
  const { UPGRADES } = await import('../src/ships.js');
  const p = atSea(), slot = UPGRADES.swivels.slot;
  const other = Object.keys(UPGRADES).find((k) => k !== 'swivels' && UPGRADES[k].slot === slot);
  const id = crate(p, { upgrade_swivels: 1, jewels: 1 });
  const equip = (item, extra = {}) => w.command(p.id, { c: 'inventory', action: 'equip', source: 'loot', crate: id, item, slot, index: 0, ...extra });
  equip('upgrade_swivels'); assert.deepEqual(p.ship.loadout.upgrades, [], 'not before it is searched');
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  equip('upgrade_swivels', { slot: 'battery' }); assert.deepEqual(p.ship.loadout.upgrades, [], 'only into a slot of its kind');
  assert.equal(w.crates.get(id).items.upgrade_swivels, 1);
  equip('upgrade_swivels');
  assert.deepEqual(p.ship.loadout.upgrades, ['swivels']);
  assert.equal(w.crates.get(id).items.upgrade_swivels, undefined, 'out of the box');
  assert.ok(!w.crates.get(id).box.layout.some((e) => e && entryId(e) === 'upgrade_swivels'));
  assert.deepEqual(p.profile.inventory.cargo, {}, 'nothing came off');
  if (other) {
    // a second of the same kind in its place: the first comes off into her hold
    w.crates.get(id).items['upgrade_' + other] = 1; w.crates.get(id).box = null;
    equip('upgrade_' + other);
    assert.deepEqual(p.ship.loadout.upgrades, [other]);
    assert.equal(p.profile.inventory.cargo.upgrade_swivels, 1);
  }
  // not in a fight
  w.crates.get(id).items.upgrade_swivels = 1; w.crates.get(id).box = null;
  p.ship.lastHit = { by: 999, t: w.t };
  equip('upgrade_swivels'); assert.equal(w.crates.get(id).items.upgrade_swivels, 1);
});
