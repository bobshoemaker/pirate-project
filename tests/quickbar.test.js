// The quick bar (src/client/quickbar.js): six sockets on the keys 1 to 6, each holding a kind of consumable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { QUICK_SLOTS, canQuick, emptyQuick, assignQuick, swapQuick, clearQuick, loadQuick, seedQuick, quickState, coolSeconds } from '../src/client/quickbar.js';
import { CONSUMABLES, COOLDOWNS, REPAIR_COOLDOWN, cooldownOf } from '../src/sim/inventory.js';
import { statusesOf } from '../src/client/status.js';
import { Ship, STORE_USE } from '../src/sim/ship.js';
import { defaultLoadout } from '../src/ships.js';

test('only consumables go on the bar', () => {
  for (const id of Object.keys(CONSUMABLES)) assert.ok(canQuick(id), id);
  for (const id of ['round_shot_1', 'planks_1', 'coin', 'nonsense', null, undefined, 3]) assert.equal(canQuick(id), false, String(id));
  const bar = emptyQuick();
  assert.equal(bar.length, QUICK_SLOTS);
  assert.equal(assignQuick(bar, 0, 'round_shot_1'), bar, 'shot is not put on it');
  assert.equal(assignQuick(bar, 6, 'repair'), bar, 'there is no seventh socket');
  assert.equal(assignQuick(bar, -1, 'repair'), bar);
});

test('a kind is never on two sockets: dropped on another, it moves there and what was there takes its place', () => {
  let bar = assignQuick(emptyQuick(), 0, 'repair');
  bar = assignQuick(bar, 1, 'grog');
  assert.deepEqual(bar.slice(0, 2), ['repair', 'grog']);
  bar = assignQuick(bar, 1, 'repair');
  assert.deepEqual(bar.slice(0, 2), ['grog', 'repair'], 'swapped');
  bar = assignQuick(bar, 4, 'repair');
  assert.deepEqual(bar, ['grog', null, null, null, 'repair', null], 'moved to an empty socket');
  bar = assignQuick(bar, 0, 'smoke_pots');
  assert.deepEqual(bar, ['smoke_pots', null, null, null, 'repair', null], 'a new kind replaces what was there');
  assert.equal(assignQuick(bar, 0, 'smoke_pots'), bar, 'the same kind again changes nothing');
});

test('sockets swap and empty', () => {
  const bar = ['repair', 'grog', null, null, null, null];
  assert.deepEqual(swapQuick(bar, 0, 3), [null, 'grog', null, 'repair', null, null]);
  assert.equal(swapQuick(bar, 0, 0), bar);
  assert.equal(swapQuick(bar, 0, 9), bar);
  assert.deepEqual(clearQuick(bar, 1), ['repair', null, null, null, null, null]);
  assert.equal(clearQuick(bar, 2), bar, 'an empty socket stays as it was');
  assert.deepEqual(bar, ['repair', 'grog', null, null, null, null], 'the bar given is never changed in place');
});

test('a saved bar is read back safely, and the first bar is the consumables in the hold', () => {
  assert.equal(loadQuick(null), null);
  assert.equal(loadQuick('not json'), null);
  assert.equal(loadQuick('{"a":1}'), null);
  assert.deepEqual(loadQuick(JSON.stringify(['repair', 'planks_1', 'repair', null, 'grog', 'boost', 'tallow'])), ['repair', null, null, null, 'grog', 'boost'],
    'not a consumable, twice, or past the sixth: dropped');
  assert.deepEqual(loadQuick('[]'), emptyQuick(), 'a bar emptied on purpose stays empty');
  assert.deepEqual(seedQuick({ grog: 2, planks_1: 4, repair: 1 }), ['repair', 'grog', null, null, null, null]);
  assert.deepEqual(seedQuick(null), emptyQuick());
  const all = Object.fromEntries(Object.keys(CONSUMABLES).map((id) => [id, 1]));
  assert.equal(seedQuick(all).filter(Boolean).length, QUICK_SLOTS, 'no more than six');
});

test('a socket says how many are aboard and why it cannot be used now', () => {
  const ship = new Ship(defaultLoadout('brig'), 0, 0, 0).state();
  const profile = (cargo, s = {}) => ({ inventory: { cargo }, ship: { ...ship, ...s }, inside: false });
  assert.deepEqual(quickState(null, profile({})), { count: 0, why: null, cool: null });
  assert.match(quickState('repair', profile({})).why, /No .* aboard/);
  assert.equal(quickState('repair', profile({ repair: 2 }, { hull: 100 })).why, 'No hull repairs needed');
  assert.deepEqual(quickState('repair', profile({ repair: 2 }, { hull: 50, repairCooldown: 0 })), { count: 2, why: null, cool: null });
  assert.match(quickState('boost', { ...profile({ boost: 1 }), inside: true }).why, /during a raid/);
});

test('a socket waiting out a cooldown counts its seconds down, and its card has them in a ring', () => {
  const ship = new Ship(defaultLoadout('brig'), 0, 0, 0);
  ship.hull = 40;
  CONSUMABLES.repair.apply(ship);
  const profile = (s, cargo = { repair: 2, repair_large: 1, grog: 1 }) => ({ inventory: { cargo }, ship: s.state(), inside: false });
  let q = quickState('repair', profile(ship));
  assert.deepEqual(q.cool, { left: REPAIR_COOLDOWN, total: REPAIR_COOLDOWN });
  assert.match(q.why, /carpenter/);
  assert.equal(coolSeconds(q.cool), REPAIR_COOLDOWN);
  assert.deepEqual(quickState('repair_large', profile(ship)).cool, q.cool, 'both kits wait on the same carpenter');
  assert.equal(quickState('grog', profile(ship)).cool, null, 'grog has no cooldown of its own');
  // the client counts down between the server's word: 4.5 s later, 10.5 left, shown as 11
  q = quickState('repair', profile(ship), 4.5);
  assert.equal(q.cool.left, REPAIR_COOLDOWN - 4.5);
  assert.equal(coolSeconds(q.cool), 11);
  // run out since the server last spoke: ready, not still "cooling"
  q = quickState('repair', profile(ship), REPAIR_COOLDOWN + 1);
  assert.equal(q.cool, null);
  assert.equal(q.why, null);
  assert.equal(quickState('repair', profile(ship, {})).cool, null, 'none aboard: nothing to wait for');
  // the hands at a job hold up the other mending stores
  ship.fire = 0.6; CONSUMABLES.fire_buckets.apply(ship); ship.wounded = 3;
  const chest = quickState('surgeon_chest', profile(ship, { surgeon_chest: 1 }));
  assert.deepEqual(chest.cool, { left: STORE_USE.mend, total: STORE_USE.mend });
  assert.match(chest.why, /hands/);
  for (const id of Object.keys(COOLDOWNS)) assert.ok(Object.hasOwn(CONSUMABLES, id), id);
});

test('the cooldowns show on the quick bar, not over the ship', () => {
  const ship = new Ship(defaultLoadout('brig'), 0, 0, 0);
  ship.hull = 40; CONSUMABLES.repair.apply(ship); ship.mendCooldown = STORE_USE.mend; ship.kegCooldown = 1;
  assert.deepEqual(statusesOf(ship.state(), true), []);
  assert.deepEqual(cooldownOf('powder_keg', ship.state()), { left: 1, total: STORE_USE.keg.every });
});

test('the keys 1 to 6 are the quick bar\'s, and C alone changes the shot', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(main, /Digit1: 'ammo1'|ammo1:/, 'the old shot keys are gone');
  assert.match(main, /\['Digit' \+ \(i \+ 1\), 'quick' \+ \(i \+ 1\)\]/);
  assert.match(main, /KeyC: 'ammo'/);
});
