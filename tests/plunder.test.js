// Plunder as things in a hold: coin in piles of three sizes, a struck ship's hold opened from alongside, a sunk ship's
// crates, and coin that comes home as gold (src/sim/plunder.js, src/sim/inventory.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage, EXIT_TIME } from '../src/sim/voyage.js';
import { DT } from '../src/sim/ship.js';
import { ITEMS, GOLD, COIN_PILE, coinArt, goldEntries, goldIn, stowGold, takeGold, bankCoin, entryId, entryLeft, LOOT_REACH } from '../src/sim/inventory.js';
import { holdOf, holdValue, TRADER_COIN } from '../src/sim/plunder.js';
import { emptyHold } from './loot-helper.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false, closings: false };
const ticks = (w, s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };

function atSea() {
  const w = new Voyage('strait', polys, quiet);
  const p = emptyHold(w.join({ name: 'Anne', loadout: { cls: 'brig', battery: 'light', upgrades: [] } }));
  p.ship.x += 300;      // clear of the way she came in by
  p.ship.speed = 0; p.ship.sail = 0;
  return { w, p };
}
/** A merchantman alongside her, laden with `cargo` gold's worth. */
function merchant(w, p, cargo = 500, dx = 60) {
  const m = w.spawnNpc('trader');
  Object.assign(m, { x: p.ship.x + dx, y: p.ship.y, speed: 0, sail: 0, cargo, hold: null });
  m.ai.route = null;
  w.index();
  return m;
}

test('coin comes in piles of one cell each, a hundred at most, and looks fuller as it fills; an amount is the fewest piles', () => {
  assert.deepEqual(GOLD, ['coin']);
  assert.equal(ITEMS.coin.count, COIN_PILE); assert.deepEqual(ITEMS.coin.size, [1, 1]);
  assert.ok(ITEMS.coin.kind === 'gold' && ITEMS.coin.price === ITEMS.coin.count, 'each piece is worth one gold');
  assert.deepEqual(goldEntries(270), ['coin', 'coin', 'coin@70']);
  assert.deepEqual(goldEntries(25), ['coin@25']);
  assert.deepEqual(goldEntries(0), []);
  assert.deepEqual([1, 33, 34, 66, 67, 100].map(coinArt), ['gold_1', 'gold_1', 'gold_2', 'gold_2', 'gold_3', 'gold_3']);
});

test('coin stowed in a hold tops up the piles there first, then goes in new piles a cell each', () => {
  const inv = { cargo: { coin: 1 }, layout: { cargo: ['coin@10'] } };
  assert.equal(stowGold(inv, 300, 8), 300);
  assert.deepEqual(inv.layout.cargo.filter(Boolean), ['coin', 'coin', 'coin', 'coin@10'], 'the pile there filled first');
  assert.equal(goldIn(inv.layout.cargo), 310);
  // full: what has no room stays where it was
  const tight = { cargo: {}, layout: { cargo: [] } };
  assert.equal(stowGold(tight, 1000, 2), 200, 'two cells take two piles, and no more');
  assert.equal(takeGold(inv), 310);
  assert.deepEqual(inv.cargo, {}); assert.equal(goldIn(inv.layout.cargo), 0);
});

test('coin put in the storehouse at home is banked as gold', () => {
  const profile = { gold: 10, inventory: { stash: { coin: 1, repair: 1 }, cargo: {}, layout: { stash: ['coin@45', 'repair'], cargo: [] } } };
  assert.equal(bankCoin(profile), 45);
  assert.equal(profile.gold, 55);
  assert.deepEqual(profile.inventory.stash, { repair: 1 });
});

test('a merchantman that strikes has her hold opened from alongside: coin and goods, dragged across one lot at a time', () => {
  const { w, p } = atSea(), inv = p.profile.inventory;
  const m = merchant(w, p, 500);
  w.strike(m, p.ship);
  const seen = w.me(p).nearbyLoot.find((q) => q.ship);
  assert.ok(seen, 'her hold is on the loot page');
  assert.equal(seen.id, -m.id); assert.equal(seen.source, m.name); assert.equal(seen.searched, true, 'open at once, no search');
  const lots = seen.box.layout.filter(Boolean);
  assert.equal(lots.reduce((n, e) => n + (GOLD.includes(entryId(e)) ? entryLeft(e) : 0), 0), Math.round(500 * TRADER_COIN), "a merchant's wealth is part coin");
  assert.ok(lots.some((e) => !GOLD.includes(entryId(e))), 'and part goods');
  // nothing comes across by itself
  ticks(w, 3);
  assert.deepEqual(inv.cargo, {});
  // a pile dragged across
  const from = seen.box.layout.findIndex((e) => e && GOLD.includes(entryId(e))), pile = seen.box.layout[from];
  w.command(p.id, { c: 'inventory', action: 'take', crate: -m.id, item: entryId(pile), from });
  assert.equal(goldIn(inv.layout.cargo), entryLeft(pile), 'in her hold');
  assert.equal(holdValue(m), Math.round(lots.reduce((n, e) => n + (GOLD.includes(entryId(e)) ? entryLeft(e) : ITEMS[entryId(e)].price), 0)) - entryLeft(pile), 'and gone from hers');
  // out of reach, or making way, it cannot be opened
  p.ship.speed = 40;
  assert.equal(w.me(p).nearbyLoot.filter((q) => q.ship).length, 1, 'listed while she lies alongside');
  const before = JSON.stringify(inv);
  const any = holdOf(m).box.layout.findIndex(Boolean);
  w.command(p.id, { c: 'inventory', action: 'take', crate: -m.id, item: entryId(holdOf(m).box.layout[any]), from: any });
  assert.equal(JSON.stringify(inv), before, 'not while she makes way');
  p.ship.speed = 0; m.x = p.ship.x + LOOT_REACH + m.half + 40;
  assert.equal(w.me(p).nearbyLoot.filter((q) => q.ship).length, 0, 'nor from too far off');
  // a ship that has not struck cannot be opened at all
  const other = merchant(w, p, 300, -60);
  w.command(p.id, { c: 'inventory', action: 'take', crate: -other.id, item: 'coin', from: 0 });
  assert.equal(JSON.stringify(inv), before);
});

test('emptied, she is stripped; an NPC pirate alongside strips her lot by lot once her hold is open', () => {
  const { w, p } = atSea();
  const m = merchant(w, p, 300);
  w.strike(m, p.ship);
  // the captain takes it all
  for (;;) {
    const h = holdOf(m), at = h.box.layout.findIndex(Boolean);
    if (at < 0) break;
    const n = Object.keys(h.items).length;
    w.command(p.id, { c: 'inventory', action: 'take', crate: -m.id, item: entryId(h.box.layout[at]), from: at });
    if (Object.keys(h.items).length === n && h.box.layout[at]) { h.box.layout[at] = null; }     // no room: left behind
  }
  w.tick();
  assert.ok(m.ai.struck.stripped, 'stripped');

  const { w: w2, p: q } = atSea();
  const m2 = merchant(w2, q, 400);
  holdOf(m2);
  const pirate = w2.spawnNpc('raider');
  Object.assign(pirate, { x: m2.x + 30, y: m2.y, speed: 0, sail: 0, cargo: 0, faction: 'pirate' });
  w2.strike(m2, pirate);
  q.ship.x -= 2000;      // the captain well away
  const worth = holdValue(m2);
  ticks(w2, 2.2);
  assert.ok(pirate.cargo > 0 && holdValue(m2) < worth, 'lots carried across');
  assert.equal(Math.round(pirate.cargo + holdValue(m2)), worth, 'nothing made or lost');
});

test('got out: the coin in her hold comes home as gold, counted in her haul', () => {
  const { w, p } = atSea();
  stowGold(p.profile.inventory, 275, p.ship.holdMax, p.ship);
  const gold = p.profile.gold;
  w.finish(p, 'escaped');
  assert.equal(p.profile.gold, gold + 275);
  assert.equal(p.voyage.done.haul, 275);
  w.finish(p, 'escaped');
  assert.equal(p.profile.gold, gold + 275);
  assert.deepEqual(p.profile.voyages, { made: 1, escaped: 1, lost: 0, plunder: 275, best: 275 });
  assert.equal(goldIn(p.profile.inventory.layout.cargo), 0, 'no coin left in the hold');
  assert.ok(!GOLD.some((id) => p.profile.inventory.cargo[id]));
});

test('heaving the cargo over the side throws her hold out a lot at a time, heaviest first, into crates astern', () => {
  const { w, p } = atSea(), inv = p.profile.inventory;
  stowGold(inv, 200, p.ship.holdMax, p.ship);
  inv.cargo.planks_3 = 1; inv.layout.cargo[30] = 'planks_3';
  const before = new Set(w.crates.keys());
  w.command(p.id, { c: 'input', list: [] });
  p.inputs.push({ seq: 1, helm: 0, sail: 0, act: 'jettison' });
  ticks(w, 12);
  assert.deepEqual(inv.cargo, {}, 'the hold is empty');
  const made = [...w.crates.values()].filter((c) => !before.has(c.id));
  assert.ok(made.length >= 1, 'floating astern');
  const all = made.flatMap((c) => c.box.layout).filter(Boolean);
  assert.ok(all.includes('planks_3'));
  assert.equal(all.reduce((n, e) => n + (GOLD.includes(entryId(e)) ? entryLeft(e) : 0), 0), 200, 'and the coin, every piece');
});

test('a ship carried by boarding has her stores in coin added to her hold, to be taken from alongside as a prize', () => {
  const { w, p } = atSea();
  const m = merchant(w, p, 200);
  const worth = holdValue(m);
  m.prizeOf = p.id;          // taken (src/sim/boarding.js makePrize)
  const seen = w.me(p).nearbyLoot.find((q) => q.ship);
  assert.ok(seen && seen.prize, 'a prize alongside has her hold open too');
  assert.ok(holdValue(m) >= worth - 1);
});

test('a sunk ship\'s cargo is shared out evenly among her crates: her coin in equal shares, her goods so each holds about as much', async () => {
  const { dropCrates } = await import('../src/sim/plunder.js');
  const w = { nextCrate: 1, t: 0, crates: new Map(), chart: null };
  const lots = ['silk', 'spices', 'spices', 'pearls', 'jewels', 'fruit', ...goldEntries(301)];
  const made = dropCrates(w, 0, 0, lots, 'Merchant ship', 3, true);
  assert.equal(made.length, 3);
  const coin = made.map((c) => goldIn(c.box.layout));
  assert.deepEqual(coin.slice().sort(), [100, 100, 101], 'each crate an equal share of her 301 coin, the odd piece to one');
  const room = made.map((c) => c.box.layout.filter(Boolean).filter((e) => !entryId(e).startsWith('coin')).length);
  assert.ok(room.every((n) => n >= 1), 'every crate gets some of her goods');
  const all = made.flatMap((c) => Object.entries(c.items)).reduce((b, [id, n]) => ({ ...b, [id]: (b[id] || 0) + n }), {});
  assert.deepEqual({ silk: all.silk, spices: all.spices, pearls: all.pearls, jewels: all.jewels, fruit: all.fruit }, { silk: 1, spices: 2, pearls: 1, jewels: 1, fruit: 1 }, 'nothing lost or doubled');
  // a little coin and nothing else is not spread thinner than a piece a crate
  const few = dropCrates(w, 0, 0, goldEntries(2), 'Merchant ship', 3, true);
  assert.deepEqual(few.map((c) => goldIn(c.box.layout)), [1, 1]);
});

test('debug: home to the cove ends the voyage at once as if she got out, her coin to the purse', () => {
  const { w, p } = atSea();
  stowGold(p.profile.inventory, 150);
  const gold = p.profile.gold;
  w.command(p.id, { c: 'debugHome' });
  assert.equal(p.voyage.done?.result, 'escaped');
  assert.equal(p.profile.gold, gold + 150);
  assert.equal(p.profile.inventory.raid, null);
  const off = new Voyage('strait', polys, { ...quiet, debug: false });
  const q = off.join({ name: 'Bess', loadout: { cls: 'brig', battery: 'light', upgrades: [] } });
  off.command(q.id, { c: 'debugHome' });
  assert.ok(!q.voyage.done, 'not with debug orders switched off');
});

test('a merchantman does not strike to one shot from close by: her nerve decides how much she stands', () => {
  for (const nerve of [0, 1]) {
    const { w, p } = atSea();
    const m = merchant(w, p, 300, 90);
    m.ai.nerve = nerve; m.ai.diehard = false;
    // fired on from within hail: a hit or two takes a little off her, and she runs on
    m.aggro = { by: p.ship.id, t: w.t }; m.hull = 93;
    for (let i = 0; i < 2 / DT; i++) { m.x = p.ship.x + 90; m.y = p.ship.y; m.aggro.t = w.t; w.tick(); }
    assert.ok(!m.ai.struck, `nerve ${nerve}: struck to a shot`);
    // hanging on her within hail wears her down: sooner for a timid crew than a stout one
    let t = 0;
    while (!m.ai.struck && t < 30) { m.x = p.ship.x + 90; m.y = p.ship.y; m.aggro.t = w.t; w.tick(); t += DT; }
    assert.ok(m.ai.struck, `nerve ${nerve}: never struck`);
    if (nerve === 0) assert.ok(t > 2 && t < 6, `timid: ${t}`); else assert.ok(t > 9 && t < 13, `stout: ${t}`);
  }
  // knocked about, she strikes at once: a timid crew at 79% hull, a stout one only under 60%
  for (const [nerve, hull, strikes] of [[0, 79, true], [1, 70, false], [1, 59, true]]) {
    const { w, p } = atSea();
    const m = merchant(w, p, 300, 600);
    Object.assign(m.ai, { nerve, diehard: false }); m.hull = hull; m.aggro = { by: p.ship.id, t: w.t };
    w.tick();
    assert.equal(!!m.ai.struck, strikes, `nerve ${nerve} at hull ${hull}`);
  }
});
