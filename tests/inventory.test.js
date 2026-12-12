import { ownerOf, progress } from '../src/sim/traders.js';
import { searchAndTake, emptyHold } from './loot-helper.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { ITEMS, weight, columns, cellsFor, fits, canPack, syncLayout, holdPlan } from '../src/sim/inventory.js';
import { CLASSES, PLAYABLE, computeStats, defaultLoadout } from '../src/ships.js';
const w = new World({ freeRoam:true,npcs: { trader: 0, navy: 0, raider: 0 } });
// Existing 12-cell scenarios exercise migrated sloop owners; fresh beginner is covered in fleet tests.
const make = () => emptyHold(w.join({loadout:defaultLoadout('sloop')}));
const cmd = (p, action, item, qty = 1) => w.command(p.id, { c: 'inventory', action, item, qty, trader:action==='ship'?'elias':ownerOf(item) });
test('new profile starts safe with a sloop; transfers reject invalid quantities and overflow', () => {
  const p = make(), inv = p.profile.inventory;
  assert.equal(p.inside, true); assert.equal(p.ship.cls, 'sloop');
  cmd(p, 'load', 'repair', 2); assert.equal(inv.stash.repair, 2); assert.equal(inv.cargo.repair, 2);
  for (const n of [-1, 0, 1.5, Infinity, '2']) cmd(p, 'load', 'repair', n);
  assert.equal(inv.cargo.repair, 2);
  inv.stash.repair = 100; cmd(p, 'load', 'repair', 100); assert.equal(inv.cargo.repair, 2);
  cmd(p, 'unload', 'repair'); assert.equal(inv.cargo.repair, 1);
});
test('equipment ownership, slot limits and atomic exchanges', () => {
  const p = make(), inv = p.profile.inventory;
  w.command(p.id, { c: 'yard', loadout: { cls: 'sloop', battery: 'light', upgrades: ['stern'] } });
  assert.deepEqual(p.ship.loadout.upgrades, ['stern']); assert.equal(inv.stash.upgrade_stern, undefined);
  inv.stash.upgrade_oak = 1;
  const before = JSON.stringify(inv.stash);
  w.command(p.id, { c: 'yard', loadout: { cls: 'sloop', battery: 'light', upgrades: ['stern', 'oak'] } });
  assert.equal(JSON.stringify(inv.stash), before);
  w.command(p.id, { c: 'yard', loadout: defaultLoadout('sloop') }); assert.equal(inv.stash.upgrade_stern, 1);
  w.command(p.id, { c: 'yard', loadout: { cls: 'sloop', battery: '__proto__', upgrades: [] } });
  assert.equal(p.ship.loadout.battery, 'light');
});
test('raid locks storage, consumes supplies, rejects stacking, and preserves state on reconnect', () => {
  const p = make(), inv = p.profile.inventory;
  cmd(p, 'load', 'repair', 2); cmd(p, 'load', 'boost', 2);
  w.command(p.id, { c: 'exit' }); assert.equal(p.inside, false);
  cmd(p, 'load', 'repair'); assert.equal(inv.cargo.repair, 2);
  p.ship.hull = 40; p.ship.leak = 10;
  cmd(p, 'use', 'repair'); assert.equal(p.ship.hull, 70); assert.equal(p.ship.leak,10); assert.equal(inv.cargo.repair, 1);
  cmd(p, 'use', 'repair'); assert.equal(inv.cargo.repair, 1);
  cmd(p, 'use', 'boost'); assert.equal(p.ship.boostLeft, 20);
  cmd(p, 'use', 'boost'); assert.equal(inv.cargo.boost, 1);
  w.checkpoint(p);
  const saved = structuredClone(p.profile); w.leave(p.id);
  const resumed = w.join(saved); assert.equal(resumed.inside, false); assert.equal(resumed.ship.hull, 70); assert.equal(resumed.ship.boostLeft, 20);
});
test('search is distance gated, capacity limited, and cannot duplicate; extraction secures cargo', () => {
  const p = make(); w.command(p.id, { c: 'exit' });
  const id = w.nextCrate++;
  w.crates.set(id, { id, x: p.ship.x, y: p.ship.y, value: 50, t0: w.t, source: 'Wreck', items: { treasure: 500, repair: 1 } });
  searchAndTake(w, p, id); assert.equal(weight(p.profile.inventory.cargo), p.ship.holdMax);
  searchAndTake(w, p, id); assert.equal(weight(p.profile.inventory.cargo), p.ship.holdMax);
  w.command(p.id, { c: 'enter' }); assert.equal(p.inside, true); assert.equal(p.profile.inventory.raid, null);
  cmd(p, 'unload', 'treasure', 12); const gold = p.profile.gold;
  cmd(p, 'sell', 'treasure', 12); assert.equal(p.profile.gold, gold + 12);
});
test('failed ship purchase rolls back and larger ships provide more capacity', () => {
  const p = make(); p.profile.gold = 10000;
  p.profile.traders.elias=progress({completed:['elias_1']},'elias');
  cmd(p, 'ship', 'brig'); cmd(p,'selectShip',p.profile.fleet.owned.at(-1).id); assert.equal(p.ship.cls, 'brig'); assert.equal(p.ship.holdMax, 36);
  p.profile.inventory.cargo.treasure = 500;
  const gold = p.profile.gold; cmd(p, 'ship', 'unknown'); assert.equal(p.ship.cls, 'brig'); assert.equal(p.profile.gold, gold);
  assert.equal(ITEMS.battery_light.price, 0);
});
test('sinking loses cargo and fitted equipment but keeps stash, then returns a recovery ship', () => {
  const p = make(); cmd(p, 'load', 'repair'); w.command(p.id, { c: 'exit' });
  const stash = structuredClone(p.profile.inventory.stash);
  p.ship.sinking = true; w.onSinking(p.ship); assert.deepEqual(p.profile.inventory.cargo, {});
  for (let i = 0; i < 220; i++) w.tick();
  assert.equal(p.inside, true); assert.equal(p.ship.cls, 'starter'); assert.deepEqual(p.profile.inventory.stash, stash);
});
test('consumable speed bonus affects motion and expires', () => {
  const a = make(), b = make();
  for (const p of [a,b]) { p.ship.refit(40000, 40000, w.wind.angle); p.ship.sail = 2; p.ship.set = [1,1]; }
  b.ship.boostLeft = 20;
  for (let i=0;i<300;i++) { a.ship.step(1/30, w.env); b.ship.step(1/30, w.env); }
  assert.ok(b.ship.speed > a.ship.speed * 1.15);
  for (let i=0;i<301;i++) b.ship.step(1/30, w.env);
  assert.equal(b.ship.boostLeft, 0);
});
test('grid moves persist exact positions and swap items without duplicating them', () => {
  const p = make(); w.me(p);
  const inv=p.profile.inventory;
  const move=(source,destination,from,to)=>w.command(p.id,{c:'inventory',action:'move',source,destination,from,to});
  move('stash','cargo',inv.layout.stash.indexOf('repair'),7);
  assert.equal(inv.layout.cargo[7],'repair'); assert.equal(inv.cargo.repair,1); assert.equal(inv.stash.repair,3);
  move('cargo','cargo',7,3); assert.equal(inv.layout.cargo[7],'repair','cell 3 is not in a sloop\'s hold: her bow is two cells across');
  move('cargo','cargo',7,4); assert.equal(inv.layout.cargo[4],'repair'); assert.equal(inv.layout.cargo[7],undefined);
  const boost=inv.layout.stash.indexOf('boost');
  move('stash','cargo',boost,4); assert.equal(inv.layout.cargo[4],'boost'); assert.equal(inv.cargo.repair,undefined); assert.equal(inv.stash.repair,4);
  w.checkpoint(p); const profile=structuredClone(p.profile); w.leave(p.id); const q=w.join(profile);
  assert.equal(q.profile.inventory.layout.cargo[4],'boost');
});
test('drag fittings validates category and ownership; cargo equipment can be fitted and swapped', () => {
  const p=make(), inv=p.profile.inventory;
  cmd(p,'load','upgrade_stern');
  const equip=(item,source,slot,index=0)=>w.command(p.id,{c:'inventory',action:'equip',item,source,slot,index});
  equip('upgrade_stern','cargo','guns'); assert.deepEqual(p.ship.loadout.upgrades,[]); assert.equal(inv.cargo.upgrade_stern,1);
  equip('upgrade_stern','cargo','hull'); assert.deepEqual(p.ship.loadout.upgrades,['stern']); assert.equal(inv.cargo.upgrade_stern,undefined);
  inv.stash.upgrade_pumps=1; equip('upgrade_pumps','stash','hull'); assert.deepEqual(p.ship.loadout.upgrades,['pumps']); assert.equal(inv.stash.upgrade_stern,1);
  equip('upgrade_oak','stash','hull'); assert.deepEqual(p.ship.loadout.upgrades,['pumps']);
  w.command(p.id,{c:'inventory',action:'unequip',item:'upgrade_pumps',destination:'cargo',to:9});
  assert.deepEqual(p.ship.loadout.upgrades,[]); assert.equal(inv.cargo.upgrade_pumps,1); assert.equal(inv.layout.cargo[9],'upgrade_pumps');
});
test('hold removal rejects overfilled cargo and ship changes compact distant cells', () => {
  const p=make(), inv=p.profile.inventory; inv.stash.upgrade_hold=1;
  w.command(p.id,{c:'inventory',action:'equip',item:'upgrade_hold',source:'stash',slot:'hold',index:0});
  assert.equal(p.ship.holdMax,27); inv.cargo.fruit=12;
  w.command(p.id,{c:'inventory',action:'unequip',item:'upgrade_hold',destination:'stash'});
  assert.equal(p.ship.holdMax,27); assert.ok(p.ship.loadout.upgrades.includes('hold'));
  inv.cargo={fruit:1}; inv.layout.cargo=Array(28).fill(null); inv.layout.cargo[26]='fruit';
  w.command(p.id,{c:'inventory',action:'unequip',item:'upgrade_hold',destination:'stash'});
  assert.equal(p.ship.holdMax,18); assert.equal(inv.layout.cargo[1],'fruit');      // the first place it lies in her hold as built: across her bow
});
test('legacy cargo overflow is preserved in the stash during one-time migration', () => {
  const p=make(); const saved=structuredClone(p.profile);
  delete saved.fleet; saved.inventory.version=1; saved.inventory.cargo={repair:20};
  const q=w.join(saved); assert.equal(weight(q.profile.inventory.cargo),18);
  assert.equal(q.profile.inventory.stash.repair,6);
  assert.equal(q.profile.inventory.version,3);
});
test('fruit and jewelry sell, and cannons/hull/crew remain obtainable from loot tables', async () => {
  const {raidLoot}=await import('../src/sim/inventory.js');
  assert.equal(raidLoot('Merchant ship',0).battery_medium,1);
  assert.equal(raidLoot('Pirate ship',0.65).upgrade_gunners,1);
  assert.equal(raidLoot('Wreck',0).upgrade_stern,1);
  const p=make();p.profile.inventory.stash.fruit=1;p.profile.inventory.stash.jewels=1;
  const gold=p.profile.gold;cmd(p,'sell','fruit');cmd(p,'sell','jewels');assert.equal(p.profile.gold,gold+268);
});

test('multi-cell items reject edge wraps and overlaps, and preserve their anchor on save', () => {
  const p=make(), inv=p.profile.inventory;
  inv.stash.battery_medium=1;
  w.me(p);
  const from=inv.layout.stash.indexOf('battery_medium');
  const move=to=>w.command(p.id,{c:'inventory',action:'move',source:'stash',destination:'cargo',from,to});
  move(3); assert.equal(inv.cargo.battery_medium,undefined); // 2-wide would wrap
  move(17); assert.equal(inv.cargo.battery_medium,undefined); // 2-high would overflow
  move(1); assert.equal(inv.cargo.battery_medium,1); assert.equal(weight(inv.cargo),4);
  const repair=inv.layout.stash.indexOf('repair');
  w.command(p.id,{c:'inventory',action:'move',source:'stash',destination:'cargo',from:repair,to:5});
  assert.equal(inv.cargo.repair,undefined); // covered cell, not a free slot
  w.checkpoint(p); const q=w.join(structuredClone(p.profile));
  assert.equal(q.profile.inventory.layout.cargo[1],'battery_medium');
});
test('cargo limits count footprint area and migration preserves enlarged items', () => {
  const p=make(), inv=p.profile.inventory;
  inv.stash.battery_medium=4;
  cmd(p,'load','battery_medium',3); cmd(p,'load','repair',4); assert.equal(weight(inv.cargo),16);
  cmd(p,'load','battery_medium'); assert.equal(inv.cargo.battery_medium,3);
  const saved=structuredClone(p.profile); delete saved.fleet; saved.inventory.version=2; saved.inventory.cargo={battery_medium:5};
  const q=w.join(saved), aboard=q.profile.inventory.cargo.battery_medium; assert.ok(aboard>=3 && aboard<=4, 'as many as her hold takes');
  assert.equal(q.profile.inventory.stash.battery_medium,1+5-aboard, 'the rest kept at home');
});
test('stash footprints never straddle chest pages', async () => {
  const {pack,cellsFor}=await import('../src/sim/inventory.js');
  const layout=pack({jewels:12,upgrade_gunners:5},'stash');
  layout.forEach((id,i)=> { if(id) assert.ok(cellsFor(id,i,'stash').every(c=>Math.floor(c/30)===Math.floor(i/30))); });
});

test('items turn a quarter round in place or while moved, and keep their turn on save', () => {
  const p = make(), inv = p.profile.inventory; w.me(p);
  inv.stash.fruit = 1; w.me(p);
  const from = inv.layout.stash.indexOf('fruit');
  // turned on the way into the hold: 1 wide, 2 deep, so it fits the last column
  w.command(p.id, { c: 'inventory', action: 'move', source: 'stash', destination: 'cargo', from, to: 7, turned: true });
  assert.equal(inv.layout.cargo[7], 'fruit~'); assert.equal(inv.cargo.fruit, 1); assert.equal(inv.stash.fruit, undefined);
  // turning it back would wrap past the edge of the hold
  w.command(p.id, { c: 'inventory', action: 'rotate', bag: 'cargo', index: 7 });
  assert.equal(inv.layout.cargo[7], 'fruit~');
  w.command(p.id, { c: 'inventory', action: 'move', source: 'cargo', destination: 'cargo', from: 7, to: 4 });
  assert.equal(inv.layout.cargo[4], 'fruit~');
  w.command(p.id, { c: 'inventory', action: 'rotate', bag: 'cargo', index: 4 });
  assert.equal(inv.layout.cargo[4], 'fruit');
  w.command(p.id, { c: 'inventory', action: 'rotate', bag: 'cargo', index: 4 });
  assert.equal(inv.layout.cargo[4], 'fruit~');
  // a square item turned takes the same cells, and shows another side; turned again, back as it was
  inv.stash.repair = 4; w.me(p);
  w.command(p.id, { c: 'inventory', action: 'move', source: 'stash', destination: 'cargo', from: inv.layout.stash.indexOf('repair'), to: 7, turned: true });
  assert.equal(inv.layout.cargo[7], 'repair~'); assert.equal(inv.cargo.repair, 1);
  w.command(p.id, { c: 'inventory', action: 'rotate', bag: 'cargo', index: 7 });
  assert.equal(inv.layout.cargo[7], 'repair');
  w.command(p.id, { c: 'inventory', action: 'rotate', bag: 'cargo', index: 7 });
  assert.equal(inv.layout.cargo[7], 'repair~');
  w.checkpoint(p); const q = w.join(structuredClone(p.profile));
  assert.equal(q.profile.inventory.layout.cargo[4], 'fruit~'); assert.equal(q.profile.inventory.cargo.fruit, 1);
  // a forged turn mark on an item the bag doesn't hold is dropped, not counted
  q.profile.inventory.layout.cargo[11] = 'jewels~'; w.me(q);
  assert.equal(q.profile.inventory.cargo.jewels, undefined); assert.ok(!q.profile.inventory.layout.cargo.includes('jewels~'));
});

test('a hold nobody has drawn is four cells across until it is big, then as near square as it comes', () => {
  assert.equal(columns('stash'), 5);
  for (const [size, cols] of [[8, 4], [24, 4], [28, 4], [36, 6], [40, 7], [54, 8], [60, 8]]) assert.equal(columns('cargo', size), cols, `a hold of ${size}`);
  // a two-wide item lies along a row of the hold's own width, and not across the end of one
  assert.deepEqual(cellsFor('fruit', 4, 'cargo', 36), [4, 5]);
  assert.equal(cellsFor('fruit', 5, 'cargo', 36), null);
  assert.deepEqual(cellsFor('fruit', 6, 'cargo', 24), [6, 7]);
  // with part of the hold taken up by plunder the grid is still the whole hold's: six across, not four
  assert.deepEqual(cellsFor('fruit', 4, 'cargo', 20, 36), [4, 5]);
  assert.ok(canPack({ jewels: 3 }, 16, 36));
  assert.equal(canPack({ jewels: 4 }, 16, 36), false, 'the fourth would lie past the sixteenth cell');
  assert.ok(canPack({ jewels: 4 }, 16), 'in a hold of sixteen, four across, they fit');
});

test('a layout made for a small plain hold is put right when the hold grows wider', () => {
  const inv = { cargo: { fruit: 2, repair: 1 }, stash: {}, layout: { cargo: [null, null, 'fruit', null, null, null, null, null, 'repair', null, 'fruit'], stash: [] } };
  syncLayout(inv, 24);
  assert.deepEqual(inv.layout.cargo.slice(0, 11), [null, null, 'fruit', null, null, null, null, null, 'repair', null, 'fruit'], 'four across: left as it was');
  syncLayout(inv, 36);      // six across: the fruit at 10 would lie over the end of its row
  const placed = inv.layout.cargo.flatMap((id, i) => (id ? cellsFor(id, i, 'cargo', 36) : []));
  assert.ok(placed.every((c) => c !== null && c < 36));
  assert.equal(new Set(placed).size, 5, 'every item has cells of its own');
  assert.equal(inv.layout.cargo[2], 'fruit'); assert.equal(inv.layout.cargo[8], 'repair');
});

test('every ship a captain can sail has a hold drawn for each size it can be, and no two are alike', () => {
  const seen = new Map();
  for (const cls of PLAYABLE) {
    const L = defaultLoadout(cls), sizes = [computeStats(L).cargoSlots];
    if (CLASSES[cls].slots.hold) sizes.push(computeStats({ ...L, upgrades: ['hold'] }).cargoSlots);
    assert.deepEqual(Object.keys(CLASSES[cls].holds).map(Number), sizes, `${cls}: a drawing for each of ${sizes}`);
    for (const size of sizes) {
      const rows = CLASSES[cls].holds[size], plan = holdPlan(cls, size);
      assert.equal(plan.size, size, `${cls} ${size}: as many cells as her hold has`);
      assert.equal(plan.cols, rows[0].length); assert.equal(plan.rows, rows.length);
      assert.ok(rows.every((r) => r.length === plan.cols && r === [...r].reverse().join('')), `${cls} ${size}: the same to port as to starboard`);
      // all of one piece: every cell is reached from the first by going through cells
      const open = new Set(plan.open), reach = new Set([plan.open[0]]), todo = [plan.open[0]];
      while (todo.length) { const c = todo.pop(); for (const n of [c % plan.cols ? c - 1 : -1, (c + 1) % plan.cols ? c + 1 : -1, c - plan.cols, c + plan.cols]) if (open.has(n) && !reach.has(n)) { reach.add(n); todo.push(n); } }
      assert.equal(reach.size, size, `${cls} ${size}: one hold, not two`);
      assert.ok(plan.open.some((c) => cellsFor('battery_medium', c, 'cargo', Infinity, plan)), `${cls} ${size}: room somewhere for a two by two`);
      assert.ok(canPack(Object.fromEntries([['repair', size]]), size, plan), `${cls} ${size}: full of single boxes`);
      const key = rows.join('/');
      assert.ok(!seen.has(key), `${cls} ${size} is drawn as ${seen.get(key)} is`); seen.set(key, cls + ' ' + size);
    }
  }
  // a ship nobody has drawn a hold for has a plain grid
  assert.deepEqual(holdPlan('trader', 60).open.slice(0, 3), [0, 1, 2]); assert.equal(holdPlan('trader', 60).cols, 8);
});

test('things lie only in cells that are the hold\'s own, and a plunder-filled hold loses its last cells', () => {
  const sloop = { cls: 'starter', holdMax: 12 };      // the beginner's boat: .##. / #### / #### / .##.
  assert.deepEqual(holdPlan('starter', 12).open, [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14]);
  assert.equal(cellsFor('repair', 0, 'cargo', 12, sloop), null, 'her bow is two cells across');
  assert.deepEqual(cellsFor('fruit', 1, 'cargo', 12, sloop), [1, 2]);
  assert.equal(cellsFor('fruit', 2, 'cargo', 12, sloop), null);
  assert.deepEqual(cellsFor('battery_medium', 1, 'cargo', 12, sloop), [1, 2, 5, 6]);
  assert.equal(cellsFor('battery_medium', 12, 'cargo', 12, sloop), null);
  assert.ok(fits([], 'battery_medium', 9, 'cargo', 12, sloop)); assert.ok(!fits([null, 'fruit'], 'battery_medium', 1, 'cargo', 12, sloop));
  // with four cells full of plunder the last four of hers are gone: the stern row and half the one before it
  assert.deepEqual(cellsFor('fruit', 8, 'cargo', 8, sloop), [8, 9]);
  assert.equal(cellsFor('fruit', 10, 'cargo', 8, sloop), null);
  assert.ok(canPack({ battery_medium: 2 }, 12, sloop)); assert.equal(canPack({ battery_medium: 3 }, 12, sloop), false, 'twelve cells, but not three squares of four');
  assert.ok(canPack({ fruit: 6 }, 12, sloop), 'six two-wide boxes: one across her bow, two in each row amidships, one across her stern');
});

test('a hold that changes shape has its cargo laid out afresh, and what will not go in is laid past its end', () => {
  const inv = { cargo: { fruit: 2, repair: 1 }, stash: {}, layout: { cargo: [], stash: [] } };
  syncLayout(inv, { cls: 'starter', holdMax: 18 });
  const cells = (hold) => inv.layout.cargo.flatMap((id, i) => (id ? cellsFor(id, i, 'cargo', hold.holdMax, hold) : []));
  assert.equal(new Set(cells({ cls: 'starter', holdMax: 18 })).size, 5);
  inv.layout.cargo = Array(23).fill(null); inv.layout.cargo[21] = 'fruit'; inv.layout.cargo[17] = 'fruit'; inv.layout.cargo[4] = 'repair';      // aft in the long hold
  syncLayout(inv, { cls: 'starter', holdMax: 18 }); assert.equal(inv.layout.cargo[21], 'fruit'); assert.equal(inv.layout.cargo[17], 'fruit');
  syncLayout(inv, { cls: 'starter', holdMax: 12 });      // the extra hold comes out: cells 17 and 21 are no longer hers
  const now = cells({ cls: 'starter', holdMax: 12 });
  assert.ok(now.every((c) => c !== null)); assert.equal(new Set(now).size, 5); assert.equal(inv.layout.cargo[4], 'repair', 'what still lies in her stays put');
  // more than she holds: nothing is lost
  inv.cargo = { battery_medium: 4 }; syncLayout(inv, { cls: 'starter', holdMax: 12 });
  assert.equal(inv.layout.cargo.filter((id) => id === 'battery_medium').length, 4);
});
