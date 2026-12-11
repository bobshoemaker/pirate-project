import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME, ITEMS } from '../src/sim/inventory.js';
import { LootSound, materialOf } from '../src/client/lootsound.js';
import SFX from '../assets/sfx/manifest.js';
import { emptyHold } from './loot-helper.js';

// The sounds come from the server's word on our captain, as the client gets it (a fresh copy each time).
const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const atSea = () => { const p = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } })); w.command(p.id, { c: 'exit' }); return p; };
const crate = (p, items) => { const id = w.nextCrate++; w.crates.set(id, { id, x: p.ship.x, y: p.ship.y, value: 0, t0: w.t, source: 'Pirate ship', items }); return id; };
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const word = (p) => JSON.parse(JSON.stringify(w.me(p)));

function listener() {
  const heard = [], stopped = [];
  const audio = { play: (name, o) => { const src = { name, stop: () => stopped.push(name) }; heard.push(name); return src; } };
  return { sound: new LootSound(audio), heard, stopped };
}

test('every thing there is has a sound to be put down with, and every loot sound is made', () => {
  for (const id of Object.keys(ITEMS)) assert.ok(SFX['loot_' + materialOf(id)], `${id}: loot_${materialOf(id)}`);
  for (const n of ['crate_pry', 'crate_open', 'loot_lift', 'loot_deny']) assert.ok(SFX[n]?.files.length, n);
  assert.equal(materialOf('jewels'), 'jewels'); assert.equal(materialOf('round_shot_2'), 'iron'); assert.equal(materialOf('planks_1'), 'wood');
  assert.equal(materialOf('silk'), 'cloth'); assert.equal(materialOf('boost'), 'glass'); assert.equal(materialOf('nonsense'), null);
});

test('a search prises the lid up, the box opens when it is done, and each thing taken aboard is put down as what it is', () => {
  const p = atSea(), id = crate(p, { jewels: 1, iron: 1 }), { sound, heard } = listener();
  let prev = word(p);
  const step = (open = true) => { const m = word(p); sound.update(prev, m, open); prev = m; };
  w.command(p.id, { c: 'search', id }); step();
  assert.deepEqual(heard, ['crate_pry', 'crate_pry'], 'two takes of prying, end to end, for the length of the search');
  ticks(SEARCH_TIME / 2); step();
  assert.equal(heard.length, 2, 'nothing more while it goes on');
  ticks(SEARCH_TIME / 2 + 0.2); step();
  assert.equal(heard.at(-1), 'crate_open');
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'jewels' }); step();
  assert.equal(heard.at(-1), 'loot_jewels');
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'iron' }); step();
  assert.equal(heard.at(-1), 'loot_iron');
  const n = heard.length;
  step(); assert.equal(heard.length, n, 'no change, no sound');
});

test('a search given up stops its prying; things moved about in the hold are heard, softer; shot spent with the inventory shut is not', () => {
  const p = atSea(), id = crate(p, { planks_1: 1 }), { sound, heard, stopped } = listener();
  let prev = word(p);
  const step = (open = true) => { const m = word(p); sound.update(prev, m, open); prev = m; };
  w.command(p.id, { c: 'search', id }); step();
  p.ship.speed = 30; w.tick(); p.ship.speed = 0; step();
  assert.deepEqual(stopped, ['crate_pry', 'crate_pry'], 'she made way: the prying stops');
  assert.ok(!heard.includes('crate_open'));
  // searched after all, and the planks taken aboard and then moved to another cell of the hold
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2); step();
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'planks_1' }); step();
  assert.equal(heard.at(-1), 'loot_wood');
  const cells = () => p.profile.inventory.layout.cargo, at = cells().findIndex((e) => e && String(e).startsWith('planks_1')), n = heard.length;
  for (let to = 0; to < 16 && cells()[at]; to++) if (to !== at) w.command(p.id, { c: 'inventory', action: 'move', source: 'cargo', destination: 'cargo', from: at, to });
  assert.ok(!cells()[at], 'the planks moved somewhere else in the hold');
  step();
  assert.equal(heard.length, n + 1); assert.equal(heard.at(-1), 'loot_wood', 'moved in the hold: the same sound, softer');
  // with the inventory shut, a thing gone from the hold (as shot is spent at the guns) makes no sound
  const m = heard.length;
  p.profile.inventory.cargo = {}; p.profile.inventory.layout.cargo = []; step(false);
  assert.equal(heard.length, m);
});
