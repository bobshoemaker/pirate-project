import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { SEARCH_TIME, ITEMS } from '../src/sim/inventory.js';
import { LootSound, materialOf, heft, lotFamily } from '../src/client/lootsound.js';
import SFX from '../assets/sfx/manifest.js';
import { emptyHold } from './loot-helper.js';

// The sounds come from the server's word on our captain, as the client gets it (a fresh copy each time).
const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const atSea = () => { const p = emptyHold(w.join({ loadout: { cls: 'sloop', battery: 'light', upgrades: [] } })); w.command(p.id, { c: 'exit' }); return p; };
const crate = (p, items) => { const id = w.nextCrate++; w.crates.set(id, { id, x: p.ship.x, y: p.ship.y, value: 0, t0: w.t, source: 'Pirate ship', items }); return id; };
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const word = (p) => JSON.parse(JSON.stringify(w.me(p)));

function listener() {
  const heard = [], stopped = [], how = [];
  const audio = { play: (name, o) => { const src = { name, stop: () => stopped.push(name) }; heard.push(name); how.push({ name, ...o }); return src; } };
  return { sound: new LootSound(audio), heard, stopped, how };
}

test('every thing there is has a sound to be put down with, and every loot sound is made', () => {
  for (const id of Object.keys(ITEMS)) assert.ok(SFX['loot_' + materialOf(id)], `${id}: loot_${materialOf(id)}`);
  for (const n of ['crate_pry', 'loot_rummage', 'crate_open', 'loot_lift', 'loot_heave', 'loot_heavy', 'loot_deny']) assert.ok(SFX[n]?.files.length, n);
  assert.equal(materialOf('jewels'), 'jewels'); assert.equal(materialOf('round_shot_2'), 'iron'); assert.equal(materialOf('planks_1'), 'wood');
  assert.equal(materialOf('silk'), 'cloth'); assert.equal(materialOf('boost'), 'glass'); assert.equal(materialOf('nonsense'), null);
});

test('a search wrenches the lid up, the box opens when it is done, and each thing taken aboard is put down as what it is', () => {
  const p = atSea(), id = crate(p, { jewels: 1, iron: 1 }), { sound, heard } = listener();
  let prev = word(p);
  const step = (open = true) => { const m = word(p); sound.update(prev, m, open); prev = m; };
  w.command(p.id, { c: 'search', id }); step();
  assert.deepEqual(heard, ['crate_pry', 'loot_rummage'], 'the lid wrenched up, then a rummage through what is inside, for the length of the search');
  ticks(SEARCH_TIME / 2); step();
  assert.equal(heard.length, 2, 'nothing more while it goes on');
  ticks(SEARCH_TIME / 2 + 0.2); step();
  assert.equal(heard.at(-1), 'crate_open');
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'jewels' }); step();
  assert.equal(heard.at(-1), 'loot_jewels');
  w.command(p.id, { c: 'inventory', action: 'take', crate: id, item: 'iron' }); step();
  assert.deepEqual(heard.slice(-2), ['loot_iron', 'loot_heavy'], 'salvaged iron is heavy: a deep thud under the clank');
  const n = heard.length;
  step(); assert.equal(heard.length, n, 'no change, no sound');
});

test('a search given up stops its prying; things moved about in the hold are heard, softer; shot spent with the inventory shut is not', () => {
  const p = atSea(), id = crate(p, { planks_1: 1 }), { sound, heard, stopped } = listener();
  let prev = word(p);
  const step = (open = true) => { const m = word(p); sound.update(prev, m, open); prev = m; };
  w.command(p.id, { c: 'search', id }); step();
  p.ship.speed = 30; w.tick(); p.ship.speed = 0; step();
  assert.deepEqual(stopped, ['crate_pry', 'loot_rummage'], 'she made way: the prying and rummaging stop');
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

test('a heavy thing is put down lower and louder than a light one, with a thud under it; a necklace rings light, whatever space it takes', () => {
  assert.ok(heft('grapeshot_1') < heft('round_shot_1') && heft('round_shot_1') < heft('planks_2') && heft('planks_2') < heft('planks_3'));
  assert.ok(heft('planks_3') > 0.9); assert.ok(heft('jewels') < 0.1, 'no weight in the rules: light');
  const { sound, heard, how } = listener();
  sound.put('round_shot_1'); sound.put('battery_culverin');
  const [ball, gun] = how.filter((o) => o.name === 'loot_iron');
  assert.ok(gun.rate < ball.rate && gun.vol > ball.vol, 'a culverin lands deeper and louder than a lot of shot');
  assert.deepEqual(heard, ['loot_iron', 'loot_iron', 'loot_heavy'], 'the thud only under the gun');
  heard.length = 0; sound.put('jewels'); sound.put('silk'); sound.put('planks_1'); sound.put('planks_3');
  assert.deepEqual(heard, ['loot_jewels', 'loot_cloth', 'loot_wood', 'loot_wood', 'loot_heavy'], 'a few boards knock; a bundle of them thuds');
  heard.length = 0; sound.lift('grapeshot_1'); sound.lift('battery_culverin'); sound.lift('jewels');
  assert.deepEqual(heard, ['loot_lift', 'loot_heave', 'loot_lift'], 'a heavy gun is heaved up, a necklace just lifted');
});

test('a lot split in two or put into another sounds of what it is: shot rolled, boards slid, coins counted', () => {
  for (const id of Object.keys(ITEMS)) if (lotFamily(id)) for (const w of ['split', 'merge']) assert.ok(SFX[`${w}_${lotFamily(id)}`]?.files.length, `${w}_${lotFamily(id)} for ${id}`);
  assert.deepEqual(['round_shot_1', 'chain_shot_1', 'grapeshot_1', 'swivel_shot_1', 'planks_2', 'coin', 'jewels'].map(lotFamily), ['shot', 'chain', 'balls', 'balls', 'planks', 'coins', null]);
  assert.equal(materialOf('swivel_shot_1'), 'iron'); assert.equal(materialOf('coin'), 'jewels');
  const p = atSea(), id = crate(p, { round_shot_1: 1, planks_3: 1 }), { sound, heard } = listener();
  let prev = word(p);
  const step = (open = true) => { const m = word(p); sound.update(prev, m, open); prev = m; };
  w.command(p.id, { c: 'search', id }); ticks(SEARCH_TIME + 0.2); step();
  // split in the box itself, before it comes aboard
  const boxAt = () => word(p).nearbyLoot.find((c) => c.id === id).box.layout.findIndex((e) => e && String(e).startsWith('planks_3'));
  w.command(p.id, { c: 'inventory', action: 'split', bag: 'loot', crate: id, index: boxAt(), n: 2 }); step();
  assert.equal(heard.at(-1), 'split_planks', 'two boards slid off the bundle in the box');
  for (const item of ['round_shot_1', 'planks_3', 'planks_1']) { w.command(p.id, { c: 'inventory', action: 'take', crate: id, item }); step(); }
  const cells = () => p.profile.inventory.layout.cargo, at = (k) => cells().findIndex((e) => e && String(e).startsWith(k));
  let n = heard.length;
  w.command(p.id, { c: 'inventory', action: 'split', bag: 'cargo', index: at('round_shot_1'), n: 10 }); step();
  assert.deepEqual(heard.slice(n), ['split_shot'], 'shot rolled out of the pile, and no thing-put-down sound for the new lot');
  n = heard.length;
  const shot = () => cells().map((e, i) => [e, i]).filter(([e]) => e && String(e).startsWith('round_shot_1')).map(([, i]) => i);
  w.command(p.id, { c: 'inventory', action: 'merge', bag: 'cargo', from: shot()[1], to: shot()[0] }); step();
  assert.deepEqual(heard.slice(n), ['merge_shot'], 'rolled back together into one lot');
  assert.equal(shot().length, 1);
  // a merge that only part fills the other lot: both lots stay, the counts change
  w.command(p.id, { c: 'inventory', action: 'split', bag: 'cargo', index: at('planks_3'), n: 1 }); step();
  assert.equal(heard.at(-1), 'split_planks');
  n = heard.length;
  const planks = () => cells().map((e, i) => [e, i]).filter(([e]) => e && String(e).startsWith('planks_')).map(([e, i]) => [String(e), i]);
  // the bundle poured into a lot of a few boards: it fills up, and the bundle stays with fewer in it
  const before = planks().length, small = planks().find(([e]) => e.startsWith('planks_1'))[1], big = planks().find(([e]) => e.startsWith('planks_3'))[1];
  w.command(p.id, { c: 'inventory', action: 'merge', bag: 'cargo', from: big, to: small }); step();
  assert.deepEqual(heard.slice(n), ['merge_planks']);
  assert.equal(planks().length, before, 'part put in: as many lots as before, holding different amounts');
});
