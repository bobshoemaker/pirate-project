// The debug panel's Equipment section: any battery, fitting or consumable, in any condition, into the storehouse at
// home or the hold at sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { debugItems, debugItem, ITEMS } from '../src/sim/inventory.js';
import { BATTERY, UPGRADES } from '../src/ships.js';
import { emptyHold } from './loot-helper.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const join = () => emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } }));
const toasts = (p) => w.drain().filter((e) => e.t === 'toast' && e.to === p.id).map((e) => e.text);

test('the debug panel offers every battery, every fitting and every consumable, and nothing else', () => {
  const ids = debugItems();
  for (const b of Object.keys(BATTERY).filter((k) => !/[+#]/.test(k))) assert.ok(ids.includes('battery_' + b), b);
  for (const u of Object.keys(UPGRADES).filter((k) => !/[+#]/.test(k))) assert.ok(ids.includes('upgrade_' + u), u);
  for (const id of ['repair', 'repair_large', 'boost']) assert.ok(ids.includes(id), id);
  for (const id of ['jewels', 'round_shot_1', 'coin', 'treasure']) assert.ok(!ids.includes(id), id);
  assert.equal(debugItem('upgrade_mortar', 3), 'upgrade_mortar#3');
  assert.equal(debugItem('battery_long', 1), 'battery_long#1');
  assert.equal(debugItem('upgrade_ram'), 'upgrade_ram');
  assert.equal(debugItem('repair', 1), 'repair', 'a consumable has no condition');
  assert.equal(debugItem('jewels'), null);
  assert.equal(debugItem('upgrade_ram+fine'), null, 'only plain pieces are asked for');
});

test('debugItem: into the storehouse at home, the hold at sea, refused where debug orders are off', () => {
  const p = join(), inv = p.profile.inventory;
  w.drain();
  w.command(p.id, { c: 'debugItem', item: 'upgrade_mortar', grade: 3 });
  assert.equal(inv.stash['upgrade_mortar#3'], 1);
  assert.ok(inv.layout.stash.includes('upgrade_mortar#3') || inv.layout.stash.includes('upgrade_mortar#3~'));
  assert.ok(toasts(p).some((t) => /Mortar \(pristine\) in the storehouse/.test(t)));
  w.command(p.id, { c: 'debugItem', item: 'jewels' });
  assert.ok(!inv.stash.jewels && toasts(p).some((t) => /no such equipment/.test(t)));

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
