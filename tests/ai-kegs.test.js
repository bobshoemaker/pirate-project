// NPC captains and powder kegs (World.dropKeg): they steer round a keg in their path, and a pirate on the run drops them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { Ship, DT, STORE_USE } from '../src/sim/ship.js';
import { avoid, flee } from '../src/sim/ai.js';
import { defaultLoadout } from '../src/ships.js';

const K = STORE_USE.keg;
/** Open sea everywhere unless land(x, y) says otherwise, no other ships, and these kegs. */
const sea = (kegs, land = () => false) => ({
  wind: { angle: Math.PI, x: -1, y: 0 },
  chart: { dist: (x, y) => (land(x, y) ? -10 : 1000) },
  cays: { near: () => [] },
  near: () => [],
  kegs: () => kegs,
});
const ship = () => { const s = new Ship(defaultLoadout('brig'), 0, 0, 0); s.speed = 40; return s; };
const clearOf = (s, h, g) => { const fx = Math.cos(h), fy = Math.sin(h), dx = g.x - s.x, dy = g.y - s.y; return Math.abs(-dx * fy + dy * fx) >= s.info.beam + K.touch; };

test('the lookout sees a keg in her path and she bears away from it, the least she must', () => {
  const s = ship();
  assert.equal(avoid(s, 0, sea([]), {}), 0, 'nothing in the way: her course as wanted');
  const g = { x: 90, y: 2 };
  const h = avoid(s, 0, sea([g]), {});
  assert.notEqual(h, 0, 'she alters course');
  assert.ok(Math.abs(h) < 0.7, `by a point or two, not about (${h.toFixed(2)})`);
  assert.ok(clearOf(s, h, g), 'and her new course clears it');
  // one far off to one side, or astern of her, is no matter
  assert.equal(avoid(s, 0, sea([{ x: 90, y: 60 }]), {}), 0);
  assert.equal(avoid(s, 0, sea([{ x: -40, y: 0 }]), {}), 0);
  assert.equal(avoid(s, 0, sea([{ x: K.touch + 400, y: 0 }]), {}), 0, 'nor one beyond her lookout');
});

test('land comes first: hemmed in, she holds on past the keg rather than put her on the rocks', () => {
  const s = ship();
  // a channel: rocks either side of her course, close aboard
  const land = (x, y) => Math.abs(y) > 25;
  const h = avoid(s, 0, sea([{ x: 90, y: 0 }], land), {});
  assert.equal(h, 0);
});

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const open = (x, y) => { for (let r = 0; r < 6000; r += 200) for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8, px = x + r * Math.cos(a), py = y + r * Math.sin(a); if (w.chart.dist(px, py) > 500) return [px, py]; } return [x, y]; };

test('a merchantman under way sails round a keg lying armed across her course, and it never touches her', () => {
  const t = w.spawnNpc('trader');
  const [x, y] = open(t.x, t.y);
  const h = w.wind.angle + Math.PI / 2;            // a beam reach: her best speed, and no tacking
  Object.assign(t, { x, y, heading: h, speed: 45, sail: 2 });
  t.ai.route = [[x + Math.cos(h) * 3000, y + Math.sin(h) * 3000]];
  const g = { id: 9001, x: x + Math.cos(h) * 140, y: y + Math.sin(h) * 140, from: null, armAt: w.t, endAt: w.t + 999 };
  w.kegs.set(g.id, g);
  const ev = [];
  for (let i = 0; i < 9 / DT; i++) { w.tick(); ev.push(...w.drain()); }
  assert.ok(!ev.some((e) => e.t === 'hit' && e.k === 'keg'), 'it did not go off');
  assert.ok(w.kegs.has(g.id), 'it is still afloat');
  const past = (t.x - x) * Math.cos(h) + (t.y - y) * Math.sin(h);
  assert.ok(past > 260, `and she sailed on past it (${past.toFixed(0)} px)`);
  w.kegs.clear(); t.gone = true; w.ships.delete(t.id);
});

test('a pirate on the run drops a keg in the path of the ship chasing her, a few seconds apart, while she has any', () => {
  const drops = [];
  const world = { t: 0, dropKeg: (s) => { drops.push(world.t); s.kegCooldown = K.every; }, fireBroadsides: () => {} };
  const env = sea([]);
  const run = (role, kegs, at = [-150, 0], heading = 0) => {
    drops.length = 0;
    const s = ship(), foe = ship(), ai = { role, kegs };
    foe.x = at[0]; foe.y = at[1]; foe.heading = heading; foe.speed = 40;
    for (world.t = 0; world.t < 12; world.t += 0.5) { s.x = 0; s.y = 0; s.heading = 0; s.kegCooldown = 0; flee(s, foe, env, world, ai); }
    return ai;
  };
  const ai = run('raider', 2);
  assert.equal(drops.length, 2, 'both her kegs');
  assert.ok(drops[1] - drops[0] >= 4, 'spread along her wake');
  assert.equal(ai.kegs, 0);
  assert.equal(run('raider', 0).kegs, 0, 'none when she has none');
  assert.equal(drops.length, 0);
  run('raider', 2, [0, -150], Math.PI / 2);
  assert.equal(drops.length, 0, 'not for a ship abeam of her');
  run('raider', 2, [-150, 0], Math.PI);
  assert.equal(drops.length, 0, 'nor for one astern sailing away');
  run('raider', 2, [-600, 0]);
  assert.equal(drops.length, 0, 'nor for one far astern');
  const m = run('trader');
  assert.equal(m.kegs, 0, 'merchantmen carry none');
  assert.equal(drops.length, 0);
});
