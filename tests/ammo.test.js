// Shot is counted: each gun that fires takes a ball (a chain shot, a stand of grape) from the captain's own hold, a lot
// keeps what is left in it wherever it goes, and with none left the guns are silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME, ITEMS, AMMO_SUPPLIES, entryId, entryLeft, withLeft, turnEntry, isTurned, ammoLeft, spendAmmo, initInventory } from '../src/sim/inventory.js';
import { emptyHold } from './loot-helper.js';
import { crewQuality } from '../src/sim/boarding.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const atSea = (upgrades = []) => { const p = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades } })); w.command(p.id, { c: 'exit' }); return p; };
const stow = (p, cells) => { const inv = p.profile.inventory; inv.layout.cargo = cells; inv.cargo = {}; for (const e of cells) if (e) inv.cargo[entryId(e)] = (inv.cargo[entryId(e)] || 0) + 1; };
const port = (p) => p.ship.guns.filter((_, i) => p.ship.gunsUp[1][i]).length;
const fire = (p) => { const before = w.pending.length, msg = w.fireBroadsides(p.ship, [1]); return { fired: w.pending.length - before, msg }; };

test('a lot that is partly used says what is left in it, and keeps it when turned', () => {
  assert.equal(entryLeft('round_shot_1'), ITEMS.round_shot_1.count, 'a full lot');
  assert.equal(withLeft('round_shot_1', 17), 'round_shot_1@17');
  assert.equal(withLeft('round_shot_1@17', ITEMS.round_shot_1.count), 'round_shot_1', 'full again: no count written');
  assert.equal(entryId('planks_1~@2'), 'planks_1'); assert.equal(isTurned('planks_1~@2'), true); assert.equal(entryLeft('planks_1~@2'), 2);
  assert.equal(turnEntry('planks_2@3', true), 'planks_2~@3'); assert.equal(turnEntry('planks_2~@3', false), 'planks_2@3');
  assert.equal(turnEntry('chain_shot_1@3', true), 'chain_shot_1~@3', 'a lot of one cell turns to show another side');
  assert.equal(entryLeft('round_shot_1@999'), ITEMS.round_shot_1.count, 'never more than a full lot');
});

test('shot comes in lots of one cell each, so a captain chooses how many to carry, and costs little', () => {
  for (const [kind, ids] of Object.entries(AMMO_SUPPLIES)) {
    assert.equal(ids.length, 1, `${kind}: one size of lot`);
    assert.deepEqual(ITEMS[ids[0]].size, [1, 1], `${ids[0]}: one cell`);
  }
  assert.ok(ITEMS.round_shot_1.count >= 24 && ITEMS.chain_shot_1.count >= 6 && ITEMS.grapeshot_1.count >= 6);
  assert.ok(ITEMS.round_shot_1.price / ITEMS.round_shot_1.count <= 0.5, 'half a gold a ball or less');
});

test('trays and crates of shot in an old save become lots of one cell holding as much', () => {
  const old = { loadout: { cls: 'sloop', battery: 'light', upgrades: [] }, inventory: { version: 3, shotGiven: true, ships: ['sloop'],
    stash: { chain_shot_3: 1 }, cargo: { round_shot_2: 2, grapeshot_1: 1 },
    layout: { stash: ['chain_shot_3'], cargo: [null, 'round_shot_2@37', null, null, null, 'round_shot_2', null, 'grapeshot_1'] } } };
  const inv = initInventory(old);
  assert.deepEqual(inv.cargo, { round_shot_1: 5, grapeshot_1: 1 }, '37 balls in two lots, 60 in three');
  assert.equal(inv.layout.cargo[1], 'round_shot_1@13', 'the odd ones where the tray lay');
  assert.equal(inv.layout.cargo[5], 'round_shot_1@12');
  assert.equal(inv.layout.cargo[7], 'grapeshot_1', 'the rest is left as it was');
  assert.deepEqual(inv.stash, { chain_shot_1: 5, swivel_shot_1: 2 }, 'forty chain shot, five lots of eight (and, once, swivel shot)');
  initInventory(old); assert.deepEqual(inv.cargo, { round_shot_1: 5, grapeshot_1: 1 }, 'only once');
});

test('each gun that fires takes a ball from the hold, from the lot with least left first; an empty lot is gone', () => {
  const p = atSea(), inv = p.profile.inventory, n = port(p);
  stow(p, [null, 'round_shot_1@' + (n + 1), null, null, 'round_shot_1']);
  const total = ammoLeft(inv, 'round');
  assert.equal(fire(p).fired, n);
  assert.equal(ammoLeft(inv, 'round'), total - n);
  assert.equal(inv.layout.cargo[1], 'round_shot_1@1', 'the partly used lot is drawn from first');
  assert.equal(spendAmmo(inv, 'round', 3), 3);
  assert.equal(inv.layout.cargo[1], null, 'used up, it is gone from the hold');
  assert.equal(inv.cargo.round_shot_1, 1, 'one lot left');
  assert.equal(inv.layout.cargo[4], withLeft('round_shot_1', ITEMS.round_shot_1.count - 2), 'and the next is broached');
});

test('with too few balls only so many guns fire; with none they are silent and stay loaded', () => {
  const p = atSea(), inv = p.profile.inventory;
  assert.ok(port(p) > 2);
  stow(p, [null, 'round_shot_1@2']);
  assert.equal(fire(p).fired, 2, 'two balls, two guns');
  assert.equal(ammoLeft(inv, 'round'), 0); assert.deepEqual(inv.cargo, {});
  p.ship.reloadPort = 0;
  const { fired, msg } = fire(p);
  assert.equal(fired, 0); assert.match(msg, /no round shot left/i);
  assert.equal(p.ship.reloadOf(1), 0, 'the guns were not fired, so they need no reloading');
  // chain shot is its own stock
  stow(p, [null, 'chain_shot_1']); p.ship.ammo = 'chain';
  assert.equal(fire(p).fired, port(p));
  assert.equal(ammoLeft(inv, 'chain'), ITEMS.chain_shot_1.count - port(p));
});

test('a ship no captain sails never runs out', () => {
  const p = atSea(), s = p.ship;
  s.owner = null;
  assert.equal(w.takeShot(s, 'round', 5), 5);
  s.owner = p.id;
  assert.equal(w.takeShot(s, 'round', 5), 0, 'her captain\'s hold is empty');
});

test('chase guns and swivels draw on the same shot', () => {
  const p = atSea(['chasers']), inv = p.profile.inventory;
  stow(p, [null, 'round_shot_1@1']);
  const before = w.pending.length;
  assert.equal(w.fireChasers(p.ship), null);
  assert.equal(w.pending.length - before, 1, 'one ball: the bow gun fires alone');
  assert.equal(ammoLeft(inv, 'round'), 0);
  p.ship.reloadChase = 0;
  assert.match(w.fireChasers(p.ship), /no round shot left/i);
});

test('swivels fire swivel shot and nothing else: with none aboard they are silent, whatever else is in the hold', () => {
  const p = atSea(['swivels']), inv = p.profile.inventory, s = p.ship;
  const foe = atSea().ship;                       // another captain, close alongside, and the two of them fighting
  Object.assign(foe, { x: s.x, y: s.y + 40 }); w.index();
  s.aggro = { by: foe.id, t: w.t };
  const volleys = () => w.drain().filter((e) => e.t === 'volley' && e.ship === s.id && e.kind === 'swivels').length;
  stow(p, [null, 'grapeshot_1', 'round_shot_1']); w.drain();
  s.swivelT = 0; w.smallArms(0.01);
  assert.equal(volleys(), 0, 'grape and round shot are no use to them');
  assert.equal(ammoLeft(inv, 'grape'), ITEMS.grapeshot_1.count); assert.equal(ammoLeft(inv, 'round'), ITEMS.round_shot_1.count);
  stow(p, [null, 'swivel_shot_1@2']);
  s.swivelT = 0; w.smallArms(0.01);
  assert.equal(volleys(), 1); assert.equal(ammoLeft(inv, 'swivel'), 1, 'a charge a volley');
});

test('swivels strengthen boarders only with swivel shot aboard; an NPC always has it', () => {
  const p = atSea(['swivels']), s = p.ship;
  stow(p, [null, 'round_shot_1']);
  const bare = crewQuality(s, w);
  stow(p, [null, 'swivel_shot_1@1']);
  assert.ok(Math.abs(crewQuality(s, w) / bare - 1.15) < 1e-9, 'loaded: 15% better boarders');
  const npc = [...w.ships.values()].find((q) => !q.owner) || Object.assign(Object.create(Object.getPrototypeOf(s)), s, { owner: null });
  npc.stats = { ...npc.stats, swivels: 1, marines: 0 };
  assert.equal(crewQuality(npc, w), crewQuality(npc), 'an NPC never runs short');
});

test('the debug panel gives a stock of every kind of shot: into the hold at sea, the storehouse at home', () => {
  const p = atSea(), inv = p.profile.inventory, msgs = () => w.drain().filter((e) => e.t === 'toast' && e.to === p.id).map((e) => e.text);
  w.drain();
  w.command(p.id, { c: 'debugAmmo' });
  assert.deepEqual(inv.cargo, { round_shot_1: 3, chain_shot_1: 1, grapeshot_1: 1, swivel_shot_1: 2, mortar_shell_1: 1 });
  assert.equal(ammoLeft(inv, 'bomb'), 4);
  assert.equal(ammoLeft(inv, 'round'), 72); assert.equal(ammoLeft(inv, 'swivel'), 24);
  assert.ok(msgs().some((t) => /8 lots of shot in the hold/.test(t)));
  // a full hold takes what it has room for and says so
  let said = [];
  for (let i = 0; i < 6 && !said.some((t) => /no room|No room/.test(t)); i++) { w.command(p.id, { c: 'debugAmmo' }); said = msgs(); }
  assert.ok(said.some((t) => /no room for \d+ more|No room in the hold/.test(t)), 'a sloop holds only so much');
  assert.ok(p.profile.inventory.layout.cargo.filter(Boolean).length <= p.ship.holdMax);
  // at home, into the storehouse
  const q = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } })), stash = { ...q.profile.inventory.stash };
  w.command(q.id, { c: 'debugAmmo' });
  assert.equal(q.profile.inventory.stash.round_shot_1, (stash.round_shot_1 || 0) + 3);
  assert.equal(q.profile.inventory.stash.swivel_shot_1, (stash.swivel_shot_1 || 0) + 2);
  // refused where debug orders are off
  const off = new World({ freeRoam: true, debug: false, npcs: { trader: 0, navy: 0, raider: 0 } }), r = off.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }), before = JSON.stringify(r.profile.inventory.stash);
  off.command(r.id, { c: 'debugAmmo' }); assert.equal(JSON.stringify(r.profile.inventory.stash), before);
});

test('a partly used lot keeps its count when left in loot and taken again, stored and loaded, and saved', () => {
  const p = atSea(), inv = p.profile.inventory;
  stow(p, [null, 'round_shot_1@17']);
  const id = w.nextCrate++; w.crates.set(id, { id, x: p.ship.x, y: p.ship.y, value: 0, t0: w.t, source: 'Wreck', items: { fruit: 1 } });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1 });
  assert.ok(w.crates.get(id).box.layout.includes('round_shot_1@17'), 'in the box, with 17 left');
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'round_shot_1' });
  assert.ok(inv.layout.cargo.includes('round_shot_1@17'), 'aboard again, still 17');
  // home: ashore and back aboard, and through a save
  w.command(p.id, { c: 'enter' }); p.inside = true;
  const at = inv.layout.cargo.indexOf('round_shot_1@17');
  w.command(p.id, { c: 'inventory', action: 'unload', item: 'round_shot_1', index: at });
  assert.ok(inv.layout.stash.includes('round_shot_1@17'), 'stored with 17 left');
  w.command(p.id, { c: 'inventory', action: 'load', item: 'round_shot_1' });
  assert.ok(inv.layout.cargo.includes('round_shot_1@17'), 'loaded with 17 left');
  w.checkpoint(p); const q = w.join(structuredClone(p.profile));
  assert.ok(q.profile.inventory.layout.cargo.includes('round_shot_1@17'), 'and so it is saved');
});

test('a new captain sails with shot aboard; one from before shot was counted is given a stock, once', () => {
  const fresh = initInventory({});
  assert.ok(fresh.cargo.round_shot_1 >= 2, 'shot aboard for the first voyage'); assert.ok(fresh.stash.round_shot_1 >= 2, 'and more at home');
  const old = { loadout: { cls: 'sloop', battery: 'light', upgrades: [] }, inventory: { version: 3, stash: { repair: 1 }, cargo: {}, ships: ['sloop'] } };
  initInventory(old); assert.equal(old.inventory.stash.round_shot_1, 5);
  initInventory(old); assert.equal(old.inventory.stash.round_shot_1, 5, 'only once');
});

test('some can be split off a lot into a lot of its own, and lots of shot put together again', () => {
  const p = atSea(), inv = p.profile.inventory;
  const cmd = (m) => w.command(p.id, { c: 'inventory', ...m });
  stow(p, [null, 'round_shot_1']);
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 10 });
  assert.equal(inv.layout.cargo[1], 'round_shot_1@14', 'fourteen left in it');
  assert.ok(inv.layout.cargo.includes('round_shot_1@10'), 'ten in a lot of their own');
  assert.equal(inv.cargo.round_shot_1, 2); assert.equal(ammoLeft(inv, 'round'), 24, 'none gained or lost');
  const before = JSON.stringify(inv.layout.cargo);
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 14 }); cmd({ action: 'split', bag: 'cargo', index: 1, n: 0 });
  assert.equal(JSON.stringify(inv.layout.cargo), before, 'not all of it, nor none');
  // put together: as much as there is room for
  const small = inv.layout.cargo.indexOf('round_shot_1@10');
  cmd({ action: 'merge', bag: 'cargo', from: small, to: 1 });
  assert.equal(inv.layout.cargo[1], 'round_shot_1', 'full again'); assert.ok(!inv.layout.cargo[small], 'the lot emptied is gone');
  assert.equal(ammoLeft(inv, 'round'), 24);
  // more than there is room for: the lot it goes into is filled, and the rest stays behind as a lot of its own
  stow(p, [null, 'round_shot_1@20', null, null, 'round_shot_1@10']);
  w.drain();
  cmd({ action: 'merge', bag: 'cargo', from: 4, to: 1 });
  assert.ok(w.drain().some((e) => e.to === p.id && e.text === '4 put in: a lot holds 24 balls, so 6 stay where they were'), 'and the captain is told why some stayed');
  assert.equal(inv.layout.cargo[1], 'round_shot_1', 'filled'); assert.equal(inv.layout.cargo[4], 'round_shot_1@6', 'six left behind');
  assert.equal(inv.cargo.round_shot_1, 2); assert.equal(ammoLeft(inv, 'round'), 30, 'none gained or lost');
  cmd({ action: 'merge', bag: 'cargo', from: 4, to: 1 });
  assert.equal(inv.layout.cargo[4], 'round_shot_1@6', 'nothing goes into a full lot');
  // not across kinds
  stow(p, [null, 'round_shot_1@12', null, null, null, null, null, null, 'chain_shot_1@4']);
  cmd({ action: 'merge', bag: 'cargo', from: 8, to: 1 });
  assert.equal(inv.layout.cargo[8], 'chain_shot_1@4'); assert.equal(inv.layout.cargo[1], 'round_shot_1@12');
  // no room to split into: nothing changes
  stow(p, [null, 'round_shot_1@12']); p.ship.cargo = p.ship.holdMax;     // the rest of her hold full of plunder
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 5 });
  assert.equal(inv.layout.cargo[1], 'round_shot_1@12'); p.ship.cargo = 0;
});
