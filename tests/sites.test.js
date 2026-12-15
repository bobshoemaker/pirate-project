// What stands ashore on a voyage: forts, villages and hamlets laid out as pieces on the ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAPS, mapFrame, CLIMATES, SITE_KINDS } from '../src/sim/maps.js';
import { layout } from '../src/sim/voyage.js';
import { Chart } from '../src/sim/chart.js';
import { drawnCoast, groundHeight } from '../src/client/coast.js';
import { placeHamlets } from '../src/client/poi.js';
import { siteLayout, hamletLayout, seat, wanted, FOOT } from '../src/client/sites.js';
import manifest from '../assets/manifest.js';

/** A map as the client sets it up: its sites, its hamlets and the ground they stand on. */
async function ashore(m) {
  const chart = new Chart((await import(`../assets/maps/${m.id}.js`)).default, mapFrame(m));
  const lay = layout(m, chart);
  const c = CLIMATES[m.climate];
  const grounds = [...lay.places, ...lay.camps], rings = grounds.map((q) => [q.fort.x, q.fort.y, q.radius]);
  const hamlets = placeHamlets(m, chart, drawnCoast(chart, rings, 1), c.cliffs, grounds, Math.min(22, 48 - rings.length));
  const drawn = drawnCoast(chart, [...rings, ...hamlets.map((h) => [h.x, h.y, h.r * 0.8])], 1);
  const env = { drawn, ground: (x, y) => groundHeight(drawn, c.cliffs, x, y) };
  const sites = grounds.map((q) => ({ id: q.id, kind: q.kind, fx: q.fort.x, fy: q.fort.y, heading: q.heading, radius: q.radius, seed: q.seed, walls: q.walls, houses: q.houses }));
  return { sites, hamlets, env, styles: [[m.walls, ...sites.map((q) => q.walls)], [m.houses]] };
}

test('sites: a piece sits on the lowest ground under it and hides the footing it does not need', () => {
  const flat = seat(() => 7, 0, 0, 0, 10, 10);
  assert.deepEqual([flat.lift, flat.sunk, flat.floor], [7, FOOT, 7], 'on the level: all of its footing is underground');
  const slope = seat((x) => 10 + x * 0.4, 0, 0, 0, 10, 10);
  assert.equal(slope.lift, 8);
  assert.equal(slope.floor, 12, 'its floor is level with the uphill side');
  assert.equal(slope.sunk, FOOT - 4, 'and the footing shows on the downhill side');
  const steep = seat((x) => 10 + x * 3, 0, 0, 0, 10, 10);
  assert.equal(steep.sunk, 0, 'on steep ground all of the footing shows');
  assert.equal(steep.floor, steep.lift + FOOT, 'and it goes no higher than that');
});

test('sites: every place lays out the same each time, from pieces that exist and that its map loads', async () => {
  const shapes = { castle: new Set(), fort: new Set(), outpost: new Set(), village: new Set(), town: new Set(), tribe: new Set() };
  for (const m of Object.values(MAPS)) {
    const { sites, hamlets, env, styles } = await ashore(m);
    for (const q of sites) {
      const settled = !!SITE_KINDS[q.kind].settled, camp = !!SITE_KINDS[q.kind].native;
      for (const ruin of camp ? [false] : [false, true]) {     // a tribe's camp is never burned
        const a = siteLayout(q, env, { ruin, sacked: ruin }), b = siteLayout(q, env, { ruin, sacked: ruin });
        assert.deepEqual(a, b, `${q.id} lays out the same twice`);
        assert.ok(a.list.length >= (settled ? 1 : camp ? 3 : 4), `${q.id} has ${a.list.length} pieces`);
        for (const p of a.list) {
          const art = manifest[p.name];
          assert.ok(art, `${q.id}: ${p.name} is in the manifest`);
          assert.ok(wanted(art.style, ...styles), `${q.id}: ${p.name} (${art.style}) is loaded for ${m.id}`);
          assert.ok(p.sunk >= 0 && p.sunk <= p.foot + 1e-9, `${q.id}: ${p.name} hides ${p.sunk} of ${p.foot}`);
          assert.ok(p.floor >= p.lift && p.floor <= p.lift + p.foot + 1e-9);
          assert.ok(Math.hypot(p.x - q.fx, p.y - q.fy) < q.radius * 2.2, `${q.id}: ${p.name} stands at the site`);
          if (ruin && !/^poi_(well|stall|boat|racks|stack|crates|plot|tent)$/.test(p.name)) assert.match(p.name, /_ruin\d?$/, `${q.id}: ${p.name} is a ruin`);
        }
        if (!ruin) {
          shapes[q.kind].add(a.list.map((p) => p.name.replace(/poi_|_(stone|sand|laterite|brick|timber|white|thatch|tile)/g, '')).sort().join(' '));
          if (camp) {
            assert.ok(a.homes.length >= 3, `${q.id} has huts`);
            assert.equal(a.list.filter((p) => p.name === 'poi_hut').length, a.homes.length);
            assert.equal(a.list.filter((p) => p.name === 'poi_fire').length, 1);
            for (const p of a.list) assert.ok(env.drawn(p.x, p.y) < 0, `${q.id}: ${p.name} stands in the sea`);
          } else if (settled) {
            assert.ok(a.homes.length >= 1, `${q.id} has houses`);
            assert.equal(a.list.filter((p) => p.name.startsWith('poi_house_')).length, a.homes.length);
            for (const [x, y] of a.homes) assert.ok(env.drawn(x, y) < 0, `${q.id}: a house in the sea`);
          } else {
            for (const p of a.list) assert.ok(env.drawn(p.x, p.y) < 0, `${q.id}: ${p.name} stands in the sea`);
          }
        }
      }
    }
    for (const h of hamlets) {
      const list = hamletLayout(h, env);
      assert.deepEqual(list, hamletLayout(h, env));
      assert.ok(list.length >= 1, `${h.id} has something standing`);
      for (const p of list) {
        assert.ok(manifest[p.name], `${h.id}: ${p.name} is in the manifest`);
        assert.ok(wanted(manifest[p.name].style, ...styles), `${h.id}: ${p.name} is loaded for ${m.id}`);
      }
    }
  }
  // no two places alike: across the maps, each kind of place comes in many shapes
  for (const [kind, set] of Object.entries(shapes)) assert.ok(set.size >= 3, `${kind}: ${set.size} different layouts`);
});

test('sites: the art comes in every style, whole and ruined', () => {
  for (const s of ['stone', 'sand', 'laterite', 'brick']) {
    for (const n of ['wall', 'rampart', 'rampart_X_gun', 'tower_X_0', 'tower_X_1', 'keep_X_0', 'keep_X_1', 'watch_X_0', 'watch_X_1', 'bastion', 'gate', 'barrack']) {
      const name = `poi_${n.includes('X') ? n.replace('X', s) : `${n}_${s}`}`;
      assert.equal(manifest[name]?.style, `walls:${s}`, name);
      assert.ok(manifest[`${name}_ruin`] || manifest[`${name}_ruin0`] || name.endsWith('_gun'), `${name} has a ruin`);
    }
  }
  for (const s of ['timber', 'white', 'thatch', 'tile']) {
    for (let k = 0; k < 5; k++) {
      assert.equal(manifest[`poi_house_${s}_${k}`]?.style, `houses:${s}`);
      assert.ok(manifest[`poi_house_${s}_${k}_ruin`]);
    }
  }
  assert.ok(!Object.keys(manifest).some((k) => /^poi_(castle|fort|outpost)_/.test(k)), 'the old one-block forts are gone');
});
