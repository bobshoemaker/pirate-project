// The shot furnace, grapnels, mortar, powder hoist and iron ram (src/ships.js): what each does at sea.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World, BOMB } from '../src/sim/world.js';
import { Ship, DT, SWITCH_DRAW } from '../src/sim/ship.js';
import { AMMO, resolveHull } from '../src/damage.js';
import { collide, RAM_HARM } from '../src/sim/collide.js';
import { boardHull, boardable, BOARD_HULL, GRAPNEL_HULL } from '../src/sim/boarding.js';
import { MORTAR_MIN, MORTAR_MAX, MORTAR_RELOAD, mortarAim, mortarLaunch } from '../src/sim/guns.js';
import { entryId, ammoLeft } from '../src/sim/inventory.js';
import { emptyHold } from './loot-helper.js';

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const ticks = (s) => { for (let i = 0; i < Math.ceil(s / DT); i++) w.tick(); };
const atSea = (upgrades = [], cls = 'sloop', battery = 'light') => { const p = emptyHold(w.join({ loadout: { cls, battery, upgrades } })); w.command(p.id, { c: 'exit' }); return p; };
const stow = (p, cells) => { const inv = p.profile.inventory; inv.layout.cargo = cells; inv.cargo = {}; for (const e of cells) if (e) inv.cargo[entryId(e)] = (inv.cargo[entryId(e)] || 0) + 1; };
const ship = (upgrades = [], cls = 'brig') => new Ship({ cls, battery: 'medium', upgrades }, 0, 0, 0);
/** Run with Math.random fixed, so a bomb falls where it is laid. */
const steady = (v, fn) => { const r = Math.random; Math.random = () => v; try { return fn(); } finally { Math.random = r; } };

test('changing the shot draws a loaded broadside, unless a powder hoist sends the new shot up', () => {
  for (const [ups, drawn] of [[[], true], [['hoist'], false]]) {
    const p = atSea(ups), s = p.ship;
    s.reloadPort = s.reloadStbd = 0;
    w.applyInput(p, { seq: 1, ammo: 'chain', sail: 0 });
    assert.equal(s.ammo, 'chain');
    if (drawn) assert.ok(Math.abs(s.reloadPort - SWITCH_DRAW * s.reloadTime) < 1e-9 && s.reloadStbd > 0, 'drawn');
    else assert.equal(s.reloadPort + s.reloadStbd, 0, 'ready at once with a hoist');
    // a side already loading loads the new shot in the time it has left
    s.reloadPort = 0.3; w.applyInput(p, { seq: 2, ammo: 'round', sail: 0 });
    assert.equal(s.reloadPort, 0.3);
    w.leave(p.id);
  }
});

test('a shot furnace heats round shot, and a red-hot hit starts fires five times as often', () => {
  const p = atSea(['furnace']), s = p.ship;
  stow(p, ['round_shot_1', 'chain_shot_1']);
  s.ammo = 'round'; w.shoot(s, 1, 0);
  assert.ok(w.balls.at(-1).hot, 'round shot comes out red-hot');
  w.shoot(s, 1, 0, 0, null, 'chain');
  assert.ok(!w.balls.at(-1).hot, 'chain shot is not heated');
  w.balls.length = 0;
  const cold = new Ship({ cls: 'sloop', battery: 'light', upgrades: [] }, 0, 0, 0);
  assert.ok(s.stats.fireStart > 1 && s.stats.reload > cold.stats.reload, 'the furnace has its price');
  w.leave(p.id);
  // the same hit, the same luck: cold shot doesn't start a fire, red-hot does
  const hit = (heated) => { const t = ship(); resolveHull(t, AMMO.round, { al: 0, ac: 5, z: 3, top: 6, dist: 100, dirAl: 0, u: 0, heated }, () => 0.04); return t.fire; };
  assert.equal(hit(1), 0);
  assert.ok(hit(5) > 0);
});

test('grapnels board a ship still at 65% hull, from farther off', () => {
  const a = ship(), g = ship(['grapnels']), d = ship([], 'sloop');
  assert.equal(boardHull(a), BOARD_HULL);
  assert.equal(boardHull(g), GRAPNEL_HULL);
  d.hull = 60;
  assert.equal(boardable(d, a), false);
  assert.equal(boardable(d, g), true);
  assert.ok(g.stats.speed < a.stats.speed);
});

test('an iron ram does the ship it strikes bow first twice the harm, and spares her own bow', () => {
  const blow = (ups) => {
    // she runs bow first into the other's side, square on
    const a = ship(ups), b = ship([], 'brig');
    a.x = 0; a.y = 0; a.heading = 0; a.speed = 60;
    b.x = a.half + b.info.beam * 0.5; b.y = 0; b.heading = Math.PI / 2; b.speed = 0;
    const harm = new Map();
    collide([a, b], () => [a, b], 10, new Map(), () => {}, (s, by, pts) => harm.set(s, (harm.get(s) || 0) + pts), () => {});
    return [harm.get(a) || 0, harm.get(b) || 0];
  };
  const [selfPlain, otherPlain] = blow([]), [selfRam, otherRam] = blow(['ram']);
  assert.ok(otherPlain > 0, 'a blow was struck');
  assert.ok(Math.abs(otherRam / otherPlain - RAM_HARM) < 0.25, `twice the harm (${otherRam} against ${otherPlain})`);
  assert.ok(selfRam < selfPlain * 0.5, 'her own bow spared');
});

test('the mortar lobs a bomb over anything to the pointer, within its reach, and it bursts on a deck', () => {
  const s0 = ship();
  assert.equal(mortarAim(s0, 10, 0).d, MORTAR_MIN, 'no nearer than its least reach');
  assert.equal(mortarAim(s0, 1000, 0).d, MORTAR_MAX, 'no farther than its most');
  assert.ok(mortarLaunch(s0, 200, 0).vz * mortarLaunch(s0, 200, 0).vz / (2 * 70) > 40, 'it goes up high, over the land');

  const p = atSea(['mortar']), s = p.ship;
  assert.equal(w.fireMortar(atSea().ship, { x: 0, y: 0 }), 'No mortar fitted (the shipwright can fit one)');
  stow(p, ['round_shot_1']);
  assert.equal(w.fireMortar(p.ship, { x: p.ship.x + 150, y: p.ship.y }), 'No mortar shells left in the hold', 'round shot is no use to it');
  stow(p, ['mortar_shell_1']);
  const left = ammoLeft(p.profile.inventory, 'bomb');
  // a target lying still at 150 px
  const t = w.spawnNpc('trader');
  // out in open water, well clear of the shore (which would shove her off it while the bomb falls)
  const dir = [...Array(16).keys()].map((k) => (k * Math.PI) / 8).find((a) => w.chart.dist(s.x + 150 * Math.cos(a), s.y + 150 * Math.sin(a)) > 80) ?? 0;
  t.x = s.x + 150 * Math.cos(dir); t.y = s.y + 150 * Math.sin(dir); t.speed = 0; t.sail = 0; t.ai = null;
  s.speed = 0; s.sail = 0;
  const hull = t.hull, crew = t.crew;
  steady(0, () => assert.equal(w.fireMortar(s, { x: t.x, y: t.y }), null));
  assert.equal(ammoLeft(p.profile.inventory, 'bomb'), left - 1, 'a shell a bomb');
  assert.equal(s.reloadMortar, MORTAR_RELOAD);
  assert.equal(w.fireMortar(s, { x: t.x, y: t.y }), 'The mortar is still loading');
  const bomb = w.balls.find((b) => b.bomb);
  assert.ok(bomb, 'a bomb in the air');
  const events = [];
  const at = [t.x, t.y, t.heading];
  // she is held where she lies: left alone, wind and current carry her a few yards while it falls
  for (let i = 0; i < 4 / DT && w.balls.includes(bomb); i++) { [t.x, t.y, t.heading] = at; t.speed = 0; w.tick(); events.push(...w.drain()); }
  const burst = events.find((e) => e.t === 'hit' && e.k === 'bomb');
  assert.ok(burst && burst.on === t.id, 'it came down on her deck');
  assert.ok(t.hull <= hull - BOMB.direct * t.hullScale + 1e-9, `her hull is broken (${hull} to ${t.hull})`);
  assert.ok(t.crew <= crew);
  w.leave(p.id);
});

test('a bomb is a heavy blow but no massacre: about a man a direct hit on a full deck, a little harm close alongside, none nearer than its least reach', () => {
  assert.ok(MORTAR_MIN >= 100, 'it cannot be dropped close aboard');
  const p = atSea(['mortar']), s = p.ship, t = w.spawnNpc('raider');
  t.ai = null; w.tick();                       // where she was put to sea, in the world's grid
  const full = t.crew, N = 400;
  let lost = 0, hull = 0;
  for (let i = 0; i < N; i++) {
    t.crew = full; t.hull = 100; t.fire = 0;
    w.burst({ from: s, power: 1 }, t.x, t.y, t);
    lost += full - t.crew; hull += 100 - t.hull;
  }
  const mean = lost / N;
  assert.ok(mean > 0.5 && mean < 1.6, `hands lost to a direct hit: ${mean.toFixed(2)}`);
  assert.ok(Math.abs(hull / N - BOMB.direct * t.hullScale) < 1e-6, 'its hull harm is fixed, and through any armor');
  // bursting in the water a few yards off her side, much less
  let near = 0;
  for (let i = 0; i < N; i++) { t.crew = full; t.hull = 100; t.fire = 0; w.burst({ from: s, power: 1 }, t.x, t.y + t.info.beam + 6, null); near += full - t.crew; }
  assert.ok(near / N < mean / 2, `hands lost to a near miss: ${(near / N).toFixed(2)}`);
  w.drain(); w.leave(p.id);
});
