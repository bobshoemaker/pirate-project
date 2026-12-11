// Shot is counted: each gun that fires takes a ball (a chain shot, a stand of grape) from the captain's own hold, a lot
// keeps what is left in it wherever it goes, and with none left the guns are silent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME, ITEMS, entryId, entryLeft, withLeft, turnEntry, isTurned, ammoLeft, spendAmmo, initInventory } from '../src/sim/inventory.js';
import { emptyHold } from './loot-helper.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const atSea = (upgrades = []) => { const p = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades } })); w.command(p.id, { c: 'exit' }); return p; };
const stow = (p, cells) => { const inv = p.profile.inventory; inv.layout.cargo = cells; inv.cargo = {}; for (const e of cells) if (e) inv.cargo[entryId(e)] = (inv.cargo[entryId(e)] || 0) + 1; };
const port = (p) => p.ship.guns.filter((_, i) => p.ship.gunsUp[1][i]).length;
const fire = (p) => { const before = w.pending.length, msg = w.fireBroadsides(p.ship, [1]); return { fired: w.pending.length - before, msg }; };

test('a lot that is partly used says what is left in it, and keeps it when turned', () => {
  assert.equal(entryLeft('round_shot_2'), ITEMS.round_shot_2.count, 'a full lot');
  assert.equal(withLeft('round_shot_2', 37), 'round_shot_2@37');
  assert.equal(withLeft('round_shot_2@37', ITEMS.round_shot_2.count), 'round_shot_2', 'full again: no count written');
  assert.equal(entryId('planks_1~@2'), 'planks_1'); assert.equal(isTurned('planks_1~@2'), true); assert.equal(entryLeft('planks_1~@2'), 2);
  assert.equal(turnEntry('chain_shot_1@3', true), 'chain_shot_1~@3'); assert.equal(turnEntry('chain_shot_1~@3', false), 'chain_shot_1@3');
  assert.equal(entryLeft('round_shot_1@999'), ITEMS.round_shot_1.count, 'never more than a full lot');
});

test('shot comes in dozens and hundreds, and costs little', () => {
  assert.ok(ITEMS.round_shot_1.count >= 24 && ITEMS.round_shot_3.count >= 100);
  for (const id of ['round_shot_1', 'round_shot_2', 'round_shot_3']) assert.ok(ITEMS[id].price / ITEMS[id].count <= 0.5, `${id}: half a gold a ball or less`);
});

test('each gun that fires takes a ball from the hold, from the lot with least left first; an empty lot is gone', () => {
  const p = atSea(), inv = p.profile.inventory, n = port(p);
  stow(p, [null, 'round_shot_1@' + (n + 1), null, null, 'round_shot_2']);
  const total = ammoLeft(inv, 'round');
  assert.equal(fire(p).fired, n);
  assert.equal(ammoLeft(inv, 'round'), total - n);
  assert.equal(inv.layout.cargo[1], 'round_shot_1@1', 'the partly used lot is drawn from first');
  assert.equal(spendAmmo(inv, 'round', 3), 3);
  assert.equal(inv.layout.cargo[1], null, 'used up, it is gone from the hold');
  assert.equal(inv.cargo.round_shot_1, undefined);
  assert.equal(inv.layout.cargo[4], withLeft('round_shot_2', ITEMS.round_shot_2.count - 2), 'and the next is broached');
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
  // a swivel volley takes grape, then round shot when the grape is gone
  stow(p, [null, 'grapeshot_1@1', 'round_shot_1@1']);
  assert.equal(w.takeShot(p.ship, 'grape', 1) || w.takeShot(p.ship, 'round', 1), 1);
  assert.equal(ammoLeft(inv, 'grape'), 0); assert.equal(ammoLeft(inv, 'round'), 1);
});

test('a partly used lot keeps its count when left in loot and taken again, stored and loaded, and saved', () => {
  const p = atSea(), inv = p.profile.inventory;
  stow(p, [null, 'round_shot_2@17']);
  const id = w.nextCrate++; w.crates.set(id, { id, x: p.ship.x, y: p.ship.y, value: 0, t0: w.t, source: 'Wreck', items: { fruit: 1 } });
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2);
  w.command(p.id, { c: 'inventory', action: 'leave', crate: id, from: 1 });
  assert.ok(w.crates.get(id).box.layout.includes('round_shot_2@17'), 'in the box, with 17 left');
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'round_shot_2' });
  assert.ok(inv.layout.cargo.includes('round_shot_2@17'), 'aboard again, still 17');
  // home: ashore and back aboard, and through a save
  w.command(p.id, { c: 'enter' }); p.inside = true;
  const at = inv.layout.cargo.indexOf('round_shot_2@17');
  w.command(p.id, { c: 'inventory', action: 'unload', item: 'round_shot_2', index: at });
  assert.ok(inv.layout.stash.includes('round_shot_2@17'), 'stored with 17 left');
  w.command(p.id, { c: 'inventory', action: 'load', item: 'round_shot_2' });
  assert.ok(inv.layout.cargo.includes('round_shot_2@17'), 'loaded with 17 left');
  w.checkpoint(p); const q = w.join(structuredClone(p.profile));
  assert.ok(q.profile.inventory.layout.cargo.includes('round_shot_2@17'), 'and so it is saved');
});

test('a new captain sails with shot aboard; one from before shot was counted is given a stock, once', () => {
  const fresh = initInventory({});
  assert.ok(fresh.cargo.round_shot_2 >= 1, 'shot aboard for the first voyage'); assert.ok(fresh.stash.round_shot_2 >= 1, 'and more at home');
  const old = { loadout: { cls: 'sloop', battery: 'light', upgrades: [] }, inventory: { version: 3, stash: { repair: 1 }, cargo: {}, ships: ['sloop'] } };
  initInventory(old); assert.equal(old.inventory.stash.round_shot_2, 2);
  initInventory(old); assert.equal(old.inventory.stash.round_shot_2, 2, 'only once');
});

test('some can be split off a lot into the smallest lot that holds them, and lots of a line put together again', () => {
  const p = atSea(), inv = p.profile.inventory;
  const cmd = (m) => w.command(p.id, { c: 'inventory', ...m });
  stow(p, [null, 'round_shot_2']);
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 20 });
  assert.equal(inv.layout.cargo[1], 'round_shot_2@40', 'forty left in the tray');
  assert.ok(inv.layout.cargo.includes('round_shot_1@20'), 'twenty in a small lot of their own');
  assert.equal(inv.cargo.round_shot_1, 1); assert.equal(ammoLeft(inv, 'round'), 60, 'none gained or lost');
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 30 });
  assert.ok(inv.layout.cargo.includes('round_shot_2@30'), 'thirty want a tray');
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 10 });
  assert.equal(inv.layout.cargo[1], 'round_shot_2@10', 'and ten can be split off it too');
  const before = JSON.stringify(inv.layout.cargo);
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 10 }); cmd({ action: 'split', bag: 'cargo', index: 1, n: 0 });
  assert.equal(JSON.stringify(inv.layout.cargo), before, 'not all of it, nor none');
  // put together: the small lot into the tray, as much as it has room for
  const small = inv.layout.cargo.findIndex((e) => e && e.startsWith('round_shot_1'));
  cmd({ action: 'merge', bag: 'cargo', from: small, to: 1 });
  assert.equal(inv.layout.cargo[1], 'round_shot_2@30'); assert.equal(inv.layout.cargo[small], null, 'the small lot emptied is gone');
  assert.equal(ammoLeft(inv, 'round'), 60);
  // not across lines
  stow(p, [null, 'round_shot_2@30', null, null, null, null, null, null, 'chain_shot_1']);
  cmd({ action: 'merge', bag: 'cargo', from: 8, to: 1 });
  assert.equal(inv.layout.cargo[8], 'chain_shot_1'); assert.equal(inv.layout.cargo[1], 'round_shot_2@30');
  // no room to split into: nothing changes
  stow(p, [null, 'round_shot_2@30']); p.ship.cargo = p.ship.holdMax;     // the rest of her hold full of plunder
  cmd({ action: 'split', bag: 'cargo', index: 1, n: 5 });
  assert.equal(inv.layout.cargo[1], 'round_shot_2@30'); p.ship.cargo = 0;
});
