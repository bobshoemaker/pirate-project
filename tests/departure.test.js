import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { MAPS, SIZES } from '../src/sim/maps.js';
import { manifestFor, departureReview, voyageDetails, company } from '../src/client/departure.js';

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

test('voyage chart reports broad ratings while preserving the actual session limit', () => {
  for (const map of MAPS) {
    const info = voyageDetails(map);
    assert.equal(info.duration, SIZES[map.size].minutes + ' min');
    assert.equal(info.players, 'Solo');
    assert.match(info.enemies, /^(Low|Medium|High)$/);
    assert.match(info.loot, /^(Low|Medium|High)$/);
    assert.ok(!('shore' in info));
  }
});

test('enemy and loot ratings vary independently and review conceals map counts', () => {
  const map = MAPS[0];
  const info = voyageDetails(map);
  const rich = voyageDetails({ ...map, traffic: { ...map.traffic, traders: 30, raiders: 0, patrols: 0 } });
  const dangerous = voyageDetails({ ...map, traffic: { ...map.traffic, traders: 0, raiders: 20 } });
  assert.deepEqual([rich.enemies, rich.loot], ['Low', 'High']);
  assert.deepEqual([dangerous.enemies, dangerous.loot], ['High', 'Low']);
  const { world, p } = home();
  const profile = world.me(p);
  profile.voyages = { made: 3, escaped: 2, best: 2000 };
  const html = departureReview(map, profile, String);
  assert.ok(html.includes(`Loot value</dt><dd><strong>${info.loot}</strong>`));
  assert.ok(html.includes(`Enemy presence</dt><dd><strong>${info.enemies}</strong>`));
  assert.doesNotMatch(html, /gold ashore|\d+ (pirates|patrols|sites|traders|settlements|strongholds|camps)/);
  assert.match(html, /2 escapes in 3 voyages · Best haul 2,000 gold/);
  assert.doesNotMatch(html, /join a voyage in progress/);
});

test('short offline voyages show the same clock in both screens', () => {
  const { world, p } = home();
  const info = voyageDetails(MAPS[0], 3);
  assert.equal(info.duration, '3 min');
  const html = departureReview(MAPS[0], world.me(p), String, info);
  assert.match(html, /Time limit<\/dt><dd><strong>3 min<\/strong>/);
  assert.match(html, /Players<\/dt><dd><strong><span class="players">Solo<\/span><\/strong>/);
});

test('the review keeps every section whatever is aboard, so packing shot moves nothing', () => {
  const { world, p } = home();
  const profile = world.me(p);
  const sections = (html) => [...html.matchAll(/<h3>([^<]+)/g)].map((m) => m[1].trim());
  const bare = departureReview(MAPS[0], profile, String);
  const { item, index } = manifestFor(profile).pack;
  world.command(p.id, { c: 'inventory', action: 'load', item, index });
  const packed = departureReview(MAPS[0], world.me(p), String);
  assert.deepEqual(sections(bare), sections(packed));
  for (const html of [bare, packed]) {
    assert.match(html, /class="dep-status/);                       // the line for the guns is there with or without shot
    assert.match(html, /assets\/inventory\/[\w+-]+\.png/);          // stores are shown by their pictures
    assert.equal((html.match(/class="bar thin"/g) || []).length, 5);  // two ratings, hull, crew and hold: all gauges
  }
});

test('the voyage chart says who else sails: alone offline or as a guest, others signed in, beginners apart', () => {
  const m = MAPS[0], room = SIZES[m.size].captains;
  assert.equal(company(m, null).players, 'Solo');
  assert.match(company(m, { shared: false }).line, /Log in to an account/);
  assert.equal(company(m, { shared: true, pool: 'open', captains: 0 }).players, `Up to ${room} captains`);
  assert.equal(company(m, { shared: true, pool: 'open', captains: 1, room }).players, `1 of ${room} captains`);
  assert.equal(company(m, { shared: true, pool: 'beginner', captains: 3, room }).players, `3 of ${room} beginners`);
  assert.match(company(m, { shared: true, pool: 'beginner' }).line, /beginner boats/);
  assert.match(company(m, { shared: true, pool: 'open' }).line, /can attack you/);
  // the review always has the line, so the risk below it never moves
  assert.match(departureReview(m, home().world.me(home().p), String, voyageDetails(m, undefined, { shared: false })), /class="company">[^]*?<span>Solo, as a guest/);
});

test('a party: the chart names the friends out on a sea, whom the captain would join, and says they can\'t harm each other', () => {
  const m = MAPS[0];
  const one = company(m, { shared: true, pool: 'open', party: true, captains: 2, room: 4, mates: ['Anne'] });
  assert.equal(one.players, 'With Anne');
  assert.match(one.line, /^Anne from your party is out here: you join that voyage\..*your party can't/);
  assert.equal(company(m, { shared: true, pool: 'open', party: true, mates: ['Anne', 'Ben', 'Cat'] }).players, 'With Anne and 2 more');
  assert.match(company(m, { shared: true, pool: 'open', party: true, mates: [] }).line, /Your party joins you if they set sail for this sea soon after\.$/);
  assert.doesNotMatch(company(m, { shared: true, pool: 'open', mates: [] }).line, /party/);
});
