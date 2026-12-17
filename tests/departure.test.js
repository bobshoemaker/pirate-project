import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { MAPS, SIZES } from '../src/sim/maps.js';
import { manifestFor, departureReview, voyageDetails } from '../src/client/departure.js';

const home = () => {
  const world = new World({ npcs: { trader: 0, navy: 0, raider: 0 } });
  const p = world.join({});
  return { world, p };
};

test('voyage review counts compatible rounds left, not full boxes or other ammunition', () => {
  const { world, p } = home();
  const profile = world.me(p);
  profile.ship.loadout.battery = 'heavy';
  profile.inventory.layout.cargo = ['grapeshot_1', 'swivel_shot_1', 'mortar_shell_1'];
  assert.equal(manifestFor(profile).empty, true);
  profile.inventory.layout.cargo.push('chain_shot_1@3', 'chain_shot_1', 'round_shot_1@1');
  assert.deepEqual(manifestFor(profile).rounds, [{ kind: 'round', count: 1 }, { kind: 'chain', count: 11 }]);
});

test('review of empty hold offers a single stash lot and still allows empty deployment', () => {
  const { world, p } = home();
  const profile = world.me(p);
  const original = structuredClone(profile.inventory);
  const html = departureReview(MAPS[0], profile, String);
  assert.match(html, /data-sail>Set Sail without ammo/);
  assert.match(html, /data-pack/);
  assert.deepEqual(profile.inventory, original);
  const { item, index, left } = manifestFor(profile).pack;
  world.command(p.id, { c: 'inventory', action: 'load', item, index });
  const next = world.me(p);
  assert.equal(next.inventory.stash[item], original.stash[item] - 1);
  assert.equal(manifestFor(next).cargo.get(item), left);
  assert.doesNotMatch(departureReview(MAPS[0], next, String), /without ammo/);
});

test('full holds and exhausted stores give distinct ways to recover', () => {
  const { world, p } = home();
  const profile = world.me(p);
  profile.inventory.cargo = { repair: profile.ship.holdMax };
  assert.equal(manifestFor(profile).pack.fits, false);
  assert.match(departureReview(MAPS[0], profile, String), /Make room in Cargo/);
  profile.inventory.layout.stash = [];
  assert.match(departureReview(MAPS[0], profile, String), /data-supplies/);
});

test('voyage chart uses each map’s private deployment, duration, and standing traffic', () => {
  for (const map of MAPS) {
    const { enemies, duration, players, loot } = voyageDetails(map);
    assert.equal(duration, SIZES[map.size].minutes + ' min');
    assert.equal(players, '1 · Solo');
    assert.equal(enemies, map.traffic.raiders + ' pirates · ' + map.traffic.patrols + ' patrols');
    assert.equal(loot, map.sites.length + ' sites · ' + map.traffic.traders + ' traders');
  }
});

test('shore estimates count raidable stores, excluding camps, ships and hidden treasure', () => {
  const map = { ...MAPS[0], sites: [{ kind: 'castle' }, { kind: 'town' }, { kind: 'tribe' }] };
  const info = voyageDetails(map);
  assert.equal(info.shore, '1,550–2,550 gold ashore');
  assert.match(info.loot, /^2 sites/);
  const { world, p } = home();
  const profile = world.me(p);
  profile.voyages = { made: 3, escaped: 2, best: 2000 };
  const html = departureReview(map, profile, String);
  assert.ok(html.includes(info.shore));
  assert.ok(html.includes(info.enemies));
  assert.match(html, /2 escapes in 3 voyages · Best haul 2,000 gold/);
  assert.doesNotMatch(html, /join a voyage in progress/);
});

test('short offline voyages show the same clock in both screens', () => {
  const { world, p } = home();
  const info = voyageDetails(MAPS[0], 3);
  assert.equal(info.duration, '3 min');
  assert.match(departureReview(MAPS[0], world.me(p), String, info), /Solo · 3 min/);
});
