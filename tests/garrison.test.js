// The garrison and the beginner boat: its warships and forts let a captain in the beginner boat alone until she provokes
// them; its xebecs carry no gunlocks; and an NPC captain pays for a change of shot as a player does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage, fleetLoadout, navyFit } from '../src/sim/voyage.js';
import { MAP_BY_ID } from '../src/sim/maps.js';
import { Ship, SWITCH_DRAW } from '../src/sim/ship.js';
import { hostile, spared } from '../src/sim/factions.js';
import { engage } from '../src/sim/ai.js';
import { CLASSES } from '../src/ships.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
const warship = (cls = 'frigate') => { const s = new Ship({ cls, battery: CLASSES[cls].battery, upgrades: navyFit(cls) }); s.faction = 'garrison'; s.ai = { role: 'navy' }; return s; };
const captain = (cls) => {
  const w = new Voyage('strait', polys, quiet);
  const p = w.join({ name: 'Anne', gold: 100 });
  if (cls) w.replaceShip(p, { cls, battery: CLASSES[cls].battery, upgrades: [] });
  w.drain();
  return { w, p, s: p.ship };
};

test('garrison: a beginner boat is spared till she fires on it; any other captain is fair game', () => {
  const { w, s } = captain('starter');
  const navy = warship();
  assert.equal(s.cls, 'starter');
  assert.ok(spared(s) && !hostile(navy, s, w.t), 'the beginner boat is let alone');
  w.ships.set(navy.id, navy);
  w.struck(navy, { from: s });
  assert.ok(s.provoked && hostile(navy, s, w.t), 'once she has hit a warship, it fires on her');
  const told = w.drain().filter((e) => e.t === 'toast' && e.to === s.owner).map((e) => e.text);
  assert.equal(told.length, 1, 'and she is told so, once');
  assert.match(told[0], /fired on the garrison/);
  w.struck(navy, { from: s });
  assert.equal(w.drain().filter((e) => e.t === 'toast').length, 0, 'not twice');

  const other = captain('sloop');
  assert.ok(!spared(other.s) && hostile(navy, other.s, other.w.t), 'a sloop is no beginner boat');
});

test('garrison: landing a party or firing on a place ashore provokes it too, and its forts then open fire', () => {
  const { w, s } = captain('starter');
  const fort = w.places.find((q) => q.hpMax > 0);
  assert.ok(fort, 'the Strait has a fort');
  // lying within its guns' reach, a beginner boat that has done no harm draws no fire
  Object.assign(s, { x: fort.fort.x + fort.range * 0.5, y: fort.fort.y, speed: 0 });
  const shots = () => { Object.assign(s, { x: fort.fort.x + fort.range * 0.5, y: fort.fort.y, speed: 0 }); w.tick(); w.drain(); const n = w.balls.length; fort.fortClock = 0; w.updateForts(1); return w.balls.length - n; };
  assert.equal(shots(), 0);
  w.alarm(fort, s);
  assert.ok(s.provoked);
  assert.ok(shots() > 0, 'now its guns answer');
});

test('garrison: xebecs carry no gunlocks, so none of them out-loads the beginner boat; the other warships keep theirs', () => {
  assert.deepEqual(navyFit('xebec'), []);
  assert.deepEqual(navyFit('frigate'), ['locks']);
  const beginner = new Ship({ cls: 'starter', battery: 'light', upgrades: [] });
  const xebec = warship('xebec');
  assert.ok(xebec.stats.reload >= beginner.stats.reload, `a xebec reloads in ${xebec.stats.reload.toFixed(2)} s, the beginner boat in ${beginner.stats.reload.toFixed(2)} s`);
  const med = { ...MAP_BY_ID.strait, waters: ['mediterranean'] };
  for (let i = 0; i < 40; i++) {
    const l = fleetLoadout(med, 'navy');
    assert.deepEqual(l.upgrades, navyFit(l.cls), l.cls);
  }
});

test('an NPC captain who wants other shot pays half a reload to draw what is loaded, as a captain does', () => {
  const env = { wind: { angle: Math.PI, x: -1, y: 0 }, chart: { dist: () => 1000 }, cays: { near: () => [] }, near: () => [], kegs: () => [] };
  const fired = [];
  const world = { t: 0, fireBroadsides: (s, sides) => { fired.push(sides[0]); s.setReload(sides[0], s.reloadTime); } };
  const s = warship('brig'), foe = new Ship({ cls: 'sloop', battery: 'light', upgrades: [] });
  s.x = 0; s.y = 0; s.heading = 0; foe.x = 0; foe.y = 50; foe.heading = 0;      // close aboard, abeam: grape is wanted
  const ai = { role: 'navy' };
  assert.equal(s.ammo, 'round');
  engage(s, foe, env, world, ai);
  assert.equal(s.ammo, 'grape', 'she changes to grape');
  assert.equal(fired.length, 0, 'and does not fire that moment');
  assert.ok(Math.abs(s.reloadOf(1) - SWITCH_DRAW * s.reloadTime) < 1e-9 && Math.abs(s.reloadOf(-1) - SWITCH_DRAW * s.reloadTime) < 1e-9, 'both broadsides drawn: half a reload each');
  // reloaded, she fires the grape, and wants no change of shot while still close
  s.reloadPort = s.reloadStbd = 0;
  engage(s, foe, env, world, ai);
  assert.equal(fired.length, 1);
  assert.equal(s.ammo, 'grape');
  // a little farther off (80 px) she keeps her grape rather than change back and forth
  foe.y = 80; s.reloadPort = s.reloadStbd = 0;
  engage(s, foe, env, world, ai);
  assert.equal(s.ammo, 'grape');
});
