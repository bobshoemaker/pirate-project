import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';

const atSea = () => {
  const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
  const p = w.join({});
  w.command(p.id, { c: 'exit' });
  assert.equal(p.inside, false);
  const cmd = (action, item, extra = {}) => w.command(p.id, { c: 'inventory', action, item, ...extra });
  const toasts = () => w.drain().filter((e) => e.t === 'toast' && e.to === p.id).map((e) => e.text);
  return { w, p, cmd, toasts };
};

test('refit at sea: a fitting in the hold goes on her, and what it replaces comes off into the hold', () => {
  const { w, p, cmd } = atSea();
  const inv = p.profile.inventory;
  inv.cargo.upgrade_swivels = 1;
  const id = p.ship.id;
  cmd('equip', 'upgrade_swivels', { source: 'cargo', slot: 'guns', index: 0 });
  assert.ok(p.ship.loadout.upgrades.includes('swivels'));
  assert.equal(inv.cargo.upgrade_swivels || 0, 0);
  assert.equal(w.ships.get(id), p.ship, 'the refitted ship is the one at sea');
  // in place of what is in the socket: the old fitting goes into the hold
  inv.cargo.upgrade_locks = 1;
  cmd('equip', 'upgrade_locks', { source: 'cargo', slot: 'guns', index: 0 });
  assert.ok(p.ship.loadout.upgrades.includes('locks') && !p.ship.loadout.upgrades.includes('swivels'));
  assert.equal(inv.cargo.upgrade_swivels, 1);
  assert.ok(inv.layout.cargo.includes('upgrade_swivels'));
  // a battery too, the old guns into the hold
  inv.cargo.battery_falconet = 1;
  const before = p.ship.loadout.battery;
  cmd('equip', 'battery_falconet', { source: 'cargo', slot: 'battery', index: 0 });
  assert.equal(p.ship.loadout.battery, 'falconet');
  assert.equal(inv.cargo['battery_' + before], 1);
  // and off again, into the hold
  cmd('unequip', 'upgrade_locks', { destination: 'cargo' });
  assert.ok(!p.ship.loadout.upgrades.includes('locks'));
  assert.equal(inv.cargo.upgrade_locks, 1);
});

test('refit at sea: only from and to the hold, and not in a fight, on fire or going down', () => {
  const { w, p, cmd, toasts } = atSea();
  const inv = p.profile.inventory;
  inv.stash.upgrade_swivels = 1;
  cmd('equip', 'upgrade_swivels', { source: 'stash', slot: 'guns', index: 0 });
  assert.ok(!p.ship.loadout.upgrades.includes('swivels'));
  assert.match(toasts().join(' '), /hold/);
  inv.cargo.upgrade_swivels = 1;
  p.ship.lastHit = { t: w.t };
  cmd('equip', 'upgrade_swivels', { source: 'cargo', slot: 'guns', index: 0 });
  assert.ok(!p.ship.loadout.upgrades.includes('swivels'));
  assert.equal(inv.cargo.upgrade_swivels, 1, 'nothing is lost when a refit is refused');
  assert.match(toasts().join(' '), /fight/);
  p.ship.lastHit = null; p.ship.fire = 1;
  cmd('equip', 'upgrade_swivels', { source: 'cargo', slot: 'guns', index: 0 });
  assert.ok(!p.ship.loadout.upgrades.includes('swivels'));
  p.ship.fire = 0;
  cmd('equip', 'upgrade_swivels', { source: 'cargo', slot: 'guns', index: 0 });
  assert.ok(p.ship.loadout.upgrades.includes('swivels'));
  cmd('unequip', 'upgrade_swivels', { destination: 'stash' });
  assert.ok(p.ship.loadout.upgrades.includes('swivels'), 'the storehouse is at home');
});

test('refit at sea: no room in the hold for what comes off, no refit', () => {
  const { p, cmd, toasts } = atSea();
  const inv = p.profile.inventory;
  inv.cargo.upgrade_swivels = 1;
  cmd('equip', 'upgrade_swivels', { source: 'cargo', slot: 'guns', index: 0 });
  assert.ok(p.ship.loadout.upgrades.includes('swivels'));
  inv.cargo = { round_shot_1: p.ship.holdMax };          // a cell of shot in every cell of her hold
  const fitted = [...p.ship.loadout.upgrades];
  cmd('unequip', 'upgrade_swivels', { destination: 'cargo' });
  assert.deepEqual(p.ship.loadout.upgrades, fitted);
  assert.deepEqual(inv.cargo, { round_shot_1: p.ship.holdMax });
  assert.match(toasts().join(' '), /full|room/i);
});
