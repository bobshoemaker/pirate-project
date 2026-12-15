// The debug panel's Equipment section: any battery, fitting or consumable, in any condition, into the storehouse at
// home or the hold at sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { debugItems, debugItem, ITEMS, occupiedSlots } from '../src/sim/inventory.js';
import { BATTERY, UPGRADES } from '../src/ships.js';
import { emptyHold } from './loot-helper.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const join = () => emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }));
const toasts = (p) => w.drain().filter((e) => e.t === 'toast' && e.to === p.id).map((e) => e.text);

test('the debug panel offers every battery, every fitting, every consumable and every trade good, and nothing else', () => {
  const ids = debugItems();
  for (const b of Object.keys(BATTERY).filter((k) => !/[+#]/.test(k))) assert.ok(ids.includes('battery_' + b), b);
  for (const u of Object.keys(UPGRADES).filter((k) => !/[+#]/.test(k))) assert.ok(ids.includes('upgrade_' + u), u);
  for (const id of ['repair', 'repair_large', 'boost']) assert.ok(ids.includes(id), id);
  for (const id of ['jewels', 'silver', 'rum']) assert.ok(ids.includes(id), id);
  for (const id of ['round_shot_1', 'coin']) assert.ok(!ids.includes(id), id);
  assert.equal(debugItem('upgrade_mortar', 3), 'upgrade_mortar#3');
  assert.equal(debugItem('battery_long', 1), 'battery_long#1');
  assert.equal(debugItem('upgrade_ram'), 'upgrade_ram');
  assert.equal(debugItem('repair', 1), 'repair', 'a consumable has no condition');
  assert.equal(debugItem('jewels', 3), 'jewels', 'a trade good has no condition');
  assert.equal(debugItem('coin'), null);
  assert.equal(debugItem('upgrade_ram+fine'), null, 'only plain pieces are asked for');
});

test('debugItem: into the storehouse at home, the hold at sea, refused where debug orders are off', () => {
  const p = join(), inv = p.profile.inventory;
  w.drain();
  w.command(p.id, { c: 'debugItem', item: 'upgrade_mortar', grade: 3 });
  assert.equal(inv.stash['upgrade_mortar#3'], 1);
  assert.ok(inv.layout.stash.includes('upgrade_mortar#3') || inv.layout.stash.includes('upgrade_mortar#3~'));
  assert.ok(toasts(p).some((t) => /Mortar \(pristine\) in the storehouse/.test(t)));
  w.command(p.id, { c: 'debugItem', item: 'silver' });
  assert.ok(inv.stash.silver === 1 && toasts(p).some((t) => /Debug: Silver bars in the storehouse/.test(t)));
  w.command(p.id, { c: 'debugItem', item: 'coin' });
  assert.ok(!inv.stash.coin && toasts(p).some((t) => /no such equipment/.test(t)));

  w.command(p.id, { c: 'exit' });
  w.drain();
  w.command(p.id, { c: 'debugItem', item: 'repair' });
  assert.equal(inv.cargo.repair, 1);
  assert.ok(toasts(p).some((t) => /Hull repair kit in the hold/.test(t)));
  assert.equal(p.ship.itemCargoWeight, ITEMS.repair.weight);
  // a sloop's hold fills, and says so
  let said = [];
  for (let i = 0; i < 20 && !said.some((t) => /No room in the hold/.test(t)); i++) { w.command(p.id, { c: 'debugItem', item: 'battery_heavy' }); said = toasts(p); }
  assert.ok(said.some((t) => /No room in the hold/.test(t)));
  assert.ok(inv.layout.cargo.filter(Boolean).length <= p.ship.holdMax);

  const off = new World({ freeRoam: true, debug: false, npcs: { trader: 0, navy: 0, raider: 0 } });
  const r = off.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }), before = JSON.stringify(r.profile.inventory.stash);
  off.command(r.id, { c: 'debugItem', item: 'upgrade_mortar' });
  assert.equal(JSON.stringify(r.profile.inventory.stash), before);
});

test('the debug assortment: a mix of every kind of thing into the hold at sea, coin too, the storehouse at home', () => {
  const kinds = (bag) => new Set(Object.keys(bag).filter((id) => bag[id] > 0).map((id) => ITEMS[id]?.kind));
  // a big hold at sea: room for the lot
  const p = emptyHold(w.join({ loadout: { cls: 'galleon', battery: 'light', upgrades: [] } }));
  w.command(p.id, { c: 'exit' });
  w.drain();
  w.command(p.id, { c: 'debugAssortment' });
  const inv = p.profile.inventory, k = kinds(inv.cargo);
  assert.ok(k.size >= 5, `several kinds in the hold: ${[...k].join(', ')}`);
  assert.ok(k.has('gold'), 'and some coin');
  assert.ok(toasts(p).some((t) => /Debug: \d+ assorted lots and \d+ gold in the hold/.test(t)));
  assert.ok(occupiedSlots(inv.cargo) <= p.ship.holdMax, 'no more than her hold has room for');
  // a sloop's small hold takes what it can and says what didn't fit
  const s = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }));
  w.command(s.id, { c: 'exit' });
  w.drain();
  for (let i = 0; i < 4; i++) w.command(s.id, { c: 'debugAssortment' });
  assert.ok(toasts(s).some((t) => /no room for \d+ more|No room in the hold/.test(t)), 'a full hold says so');
  // at home: into the storehouse, and no coin (coin brought home is banked)
  const h = join(), before = { ...h.profile.inventory.stash };
  w.command(h.id, { c: 'debugAssortment' });
  const added = Object.keys(h.profile.inventory.stash).filter((id) => (h.profile.inventory.stash[id] || 0) > (before[id] || 0));
  assert.ok(added.length >= 5, 'a mix in the storehouse');
  assert.ok(!added.some((id) => ITEMS[id]?.kind === 'gold'), 'no coin at home');
  // refused where debug orders are off
  const off = new World({ freeRoam: true, debug: false, npcs: { trader: 0, navy: 0, raider: 0 } });
  const r = off.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }), was = JSON.stringify(r.profile.inventory);
  off.command(r.id, { c: 'debugAssortment' });
  assert.equal(JSON.stringify(r.profile.inventory), was);
});
