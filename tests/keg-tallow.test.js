// Tallow and powder kegs (consumables, src/sim/inventory.js): a greased bottom, and kegs dropped astern for whoever follows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { Host } from '../src/sim/host.js';
import { Ship, DT, STORE_USE } from '../src/sim/ship.js';
import { CONSUMABLES, useBlocked } from '../src/sim/inventory.js';
import { defaultLoadout } from '../src/ships.js';
import { emptyHold } from './loot-helper.js';

const env = { wind: { angle: 0, x: 1, y: 0 }, depth: () => 100 };
const ship = (cls = 'brig') => { const s = new Ship(defaultLoadout(cls), 0, 0, Math.PI / 2); s.sail = 2; s.set = [1, 1]; return s; };
const run = (s, secs, helm = 0) => { for (let i = 0; i < secs / DT; i++) { s.helm = helm; s.step(DT, env, true); } };
const K = STORE_USE.keg;

test('tallow: a greased bottom sails faster, gathers way quicker and keeps more of it through a turn, for a minute', () => {
  const plain = ship(), slick = ship();
  assert.equal(useBlocked('tallow', slick, true), 'Grease her bottom when there is somewhere to run');
  assert.equal(useBlocked('tallow', slick), null);
  CONSUMABLES.tallow.apply(slick);
  assert.equal(useBlocked('tallow', slick), 'Her bottom is still greased');
  run(plain, 3); run(slick, 3);
  assert.ok(slick.speed > plain.speed * STORE_USE.tallow.speed, `quicker off the mark (${slick.speed.toFixed(1)} against ${plain.speed.toFixed(1)})`);
  run(plain, 30); run(slick, 30);
  const top = slick.speed / plain.speed;
  assert.ok(Math.abs(top - STORE_USE.tallow.speed) < 0.02, `faster at her best by about an eighth (${top.toFixed(3)})`);
  // hard over for a few seconds: she loses less of what way she had
  const a = plain.speed, b = slick.speed;
  run(plain, 4, 1); run(slick, 4, 1);
  assert.ok(slick.speed / b > plain.speed / a, `keeps her way in the turn (${(slick.speed / b).toFixed(3)} against ${(plain.speed / a).toFixed(3)})`);
  run(slick, STORE_USE.tallow.time);
  assert.equal(slick.tallowLeft, 0, 'and it wears off');
});

test('tallow wears off in port, and the ledger reads her greased bottom from a snapshot of her', () => {
  const s = ship();
  CONSUMABLES.tallow.apply(s);
  const snap = JSON.parse(JSON.stringify(s.state()));
  assert.equal(snap.tallowLeft, STORE_USE.tallow.time);
  assert.equal(useBlocked('tallow', snap), useBlocked('tallow', s));
  const c = new Ship(defaultLoadout('brig'), 0, 0, 0);
  c.setState(snap);
  assert.equal(c.tallowLeft, STORE_USE.tallow.time, 'her own client predicts her speed with it');
});

const w = new World({ freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } });
const atSea = () => { const p = emptyHold(w.join({ loadout: { cls: 'brig', battery: 'medium', upgrades: [] } })); w.command(p.id, { c: 'exit' }); return p; };
const give = (p, n) => { const inv = p.profile.inventory; for (let i = 0; i < n; i++) inv.layout.cargo[i] = 'powder_keg'; inv.cargo.powder_keg = n; };
const use = (p) => w.command(p.id, { c: 'inventory', action: 'use', item: 'powder_keg' });
/** Some open water well clear of any shore. */
const open = (x, y) => { for (let r = 0; r < 4000; r += 200) for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8, px = x + r * Math.cos(a), py = y + r * Math.sin(a); if (w.chart.dist(px, py) > 250) return [px, py]; } return [x, y]; };
const still = (s, x, y, h = 0) => { s.x = x; s.y = y; s.heading = h; s.speed = 0; s.sail = 0; s.set = [0, 0]; s.ai = null; };
const tick = (secs, hold = []) => { const ev = []; for (let i = 0; i < Math.round(secs / DT); i++) { for (const [s, x, y, h] of hold) still(s, x, y, h); w.tick(); ev.push(...w.drain()); } return ev; };
const bursts = (ev) => ev.filter((e) => e.t === 'hit' && e.k === 'keg');

test('a powder keg goes over her stern with its match lit, one every second and a half, and none in port', () => {
  const p = atSea(), s = p.ship;
  give(p, 2);
  const [x, y] = open(s.x, s.y);
  still(s, x, y);
  use(p);
  assert.equal(p.profile.inventory.cargo.powder_keg, 1, 'one keg used');
  const [g] = [...w.kegs.values()];
  assert.ok(g, 'a keg afloat');
  assert.ok(g.x < s.x - s.half && Math.abs(g.y - s.y) < 1, 'astern of her');
  assert.equal(g.armAt - w.t, K.arm);
  assert.equal(useBlocked('powder_keg', s), 'The last keg is still going over');
  use(p);
  assert.equal(p.profile.inventory.cargo.powder_keg, 1, 'refused till the last is over the side');
  assert.equal(useBlocked('powder_keg', s, true), 'Kegs go over the side at sea');
  w.kegs.clear();
  w.leave(p.id);
});

test('a keg goes off against the first hull that touches it once it is armed, and not before', () => {
  const p = atSea(), s = p.ship;
  give(p, 1);
  const [x, y] = open(s.x, s.y);
  still(s, x, y);
  use(p);
  const g = [...w.kegs.values()][0];
  const t = w.spawnNpc('trader');
  // she sails off; the other lies right on top of it while it is still arming
  const hold = () => [[s, x + 400, y, 0], [t, g.x, g.y, Math.PI / 2]];
  const hull = t.hull;
  assert.deepEqual(bursts(tick(K.arm - 0.5, hold())), [], 'not armed yet');
  assert.equal(t.hull, hull);
  // tick by tick, so the hull is read before any fire it starts has burned
  let ev = [];
  for (let i = 0; i < 1 / DT && !ev.length; i++) ev = bursts(tick(DT, hold()));
  assert.equal(ev.length, 1, 'it went off');
  assert.equal(ev[0].on, t.id, 'against her side');
  assert.ok(Math.abs(hull - t.hull - K.hull * t.hullScale) < 1e-6, `her hull is broken, through any armor (${hull} to ${t.hull})`);
  assert.equal(w.kegs.size, 0);
  assert.ok(t.lastHit?.by === s.id, 'and the captain who dropped it gets the blame');
  t.gone = true; w.ships.delete(t.id);
  w.leave(p.id);
});

test('its fuse burns down in the end; a ball beside it or a burst near it sets it off sooner, one keg after another', () => {
  const p = atSea(), s = p.ship;
  give(p, 3);
  const [x, y] = open(s.x, s.y);
  still(s, x, y);
  use(p);
  const away = [[s, x + 600, y, 0]];
  const ev = tick(K.life + 0.5, away);
  assert.equal(bursts(ev).length, 1, 'the fuse burned down');
  assert.equal(bursts(ev)[0].on, 0, 'in open water');
  // two kegs side by side, and a ball skips along beside one: both go, one a moment after the other
  still(s, x, y);
  use(p); tick(K.every + 0.1, [[s, x, y, 0]]); use(p);
  assert.equal(w.kegs.size, 2);
  const [a, b] = [...w.kegs.values()];
  b.x = a.x + 10; b.y = a.y;
  w.balls.push({ id: 9999, x: a.x + 2, y: a.y, z: 1, vx: 0, vy: 0, vz: 0, g: 0, from: s, kind: 'round' });
  const one = bursts(tick(DT, away));
  w.balls.length = 0;
  assert.equal(one.length, 1, 'the one beside the ball at once');
  assert.equal(one[0].keg, a.id);
  const two = bursts(tick(0.5, away));
  assert.equal(two.length, 1, 'and the burst sets off its neighbor');
  assert.equal(two[0].keg, b.id);
  w.leave(p.id);
});

test('the kegs in sight go to each captain with every tick, armed or not, with what is left of their fuses', () => {
  const sent = [];
  const h = Object.create(Host.prototype);
  h.world = w; h.sessions = [];
  const p = atSea(); give(p, 1);
  const [x, y] = open(p.ship.x, p.ship.y);
  still(p.ship, x, y);
  use(p);
  h.sessions.push({ player: p, outbox: [], known: new Map(), send: (m) => sent.push(m) });
  h.broadcast();
  const msg = JSON.parse(sent.find((m) => typeof m === 'string'));
  assert.equal(msg.kegs?.length, 1);
  const [id, kx, ky, armed, left] = msg.kegs[0];
  assert.ok(w.kegs.has(id) && Math.abs(kx - w.kegs.get(id).x) < 0.1 && Math.abs(ky - w.kegs.get(id).y) < 0.1);
  assert.equal(armed, 0);
  assert.ok(Math.abs(left - K.life) < 0.2);
  w.kegs.clear();
  w.leave(p.id);
});
