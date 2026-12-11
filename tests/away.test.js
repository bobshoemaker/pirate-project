// A captain whose connection drops on a voyage: her crew keep the ship till they come back, give her up, or the voyage ends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Host } from '../src/sim/host.js';
import { Voyage, EXIT_TIME } from '../src/sim/voyage.js';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false, closings: false };
const TOKEN = 'ab'.repeat(16);

function setup() {
  const saved = new Map();
  const store = { load: (t) => (saved.has(t) ? structuredClone(saved.get(t)) : null), save: (t, p) => saved.set(t, structuredClone(p)), token: () => TOKEN };
  const w = new Voyage('strait', polys, quiet);
  const host = new Host(w, store);
  const connect = () => {
    const got = [];
    const se = host.open((d) => { if (typeof d === 'string') got.push(JSON.parse(d)); });
    se.receive(JSON.stringify({ t: 'hello', token: TOKEN, name: 'Anne' }));
    return { se, got, events: () => got.flatMap((m) => (m.t === 's' ? m.ev : [])) };
  };
  return { w, host, saved, connect };
}
const run = (host, seconds, each = () => {}) => { for (let i = 0; i < seconds / DT; i++) { each(); host.advance(DT); } };

test('dropped, the ship stays at sea under her crew, and the captain comes back aboard her as she is', () => {
  const { w, host, connect } = setup();
  const a = connect();
  const p = a.se.player, s = p.ship;
  p.voyage.clear = true;
  s.x += 200; s.cargo = 5;
  a.se.close();
  assert.equal(host.sessions.size, 0);
  assert.ok(host.awayFor(TOKEN), 'held for them');
  assert.ok(p.away && !p.voyage.done, 'the voyage goes on');
  assert.ok(w.ships.has(s.id), 'her ship is still on the sea');
  run(host, 20);
  assert.ok(!p.voyage.done && w.ships.has(s.id));
  const b = connect();
  assert.equal(b.se.player, p, 'the same captain');
  assert.equal(host.away.size, 0);
  assert.equal(p.away, null);
  assert.equal(b.got[0].t, 'welcome');
  assert.equal(b.got[0].ship, s.id, 'aboard the same ship');
  assert.equal(b.got[0].voyage.map, 'strait');
  run(host, 0.2);
  assert.ok(b.events().some((e) => e.t === 'toast' && /^Back aboard/.test(e.text)));
  assert.equal(s.cargo, 5, 'what she carried is still aboard');
});

test('while away she never sets out for a way out, but a count already running finishes and she gets out', () => {
  const { w, host, saved, connect } = setup();
  const a = connect();
  const p = a.se.player, s = p.ship;
  p.voyage.clear = true;
  const e = w.edges[1];
  // not counting when the connection went: drifted into a ring, she is taken out of it and no count starts
  a.se.close();
  s.x = e.x; s.y = e.y; s.speed = 0;
  run(host, EXIT_TIME + 5);
  assert.equal(p.voyage.done, null);
  assert.equal(p.voyage.exit, null);
  // back aboard, and counting when it goes
  const b = connect();
  for (let i = 0; i < 3 / DT; i++) { s.x = e.x; s.y = e.y; s.speed = 0; host.advance(DT); }
  assert.ok(p.voyage.exit, 'counting');
  b.se.close();
  run(host, EXIT_TIME);
  assert.equal(p.voyage.done?.result, 'escaped', 'her crew held her in the ring till she was clear');
  assert.equal(host.away.size, 0, 'and let go once it is over');
  assert.equal(saved.get(TOKEN).whileAway?.result, 'escaped', 'banked, and they will be told');
});

test('attacked while away, her crew fight back', () => {
  const { w, host, connect } = setup();
  const a = connect();
  const p = a.se.player, s = p.ship;
  p.voyage.clear = true;
  s.x = 3000; s.y = 3000;
  for (let i = 0; i < 400 && w.chart.dist(s.x, s.y) < 400; i++) s.x += 50;
  a.se.close();
  const foe = w.spawnNpc('raider');
  foe.x = s.x + 120; foe.y = s.y + 60;
  s.lastHit = { by: foe.id, t: w.t };
  run(host, 0.1);
  assert.ok(s.sail > 0, 'she makes sail to fight');
});

test('the captain can give her up from ashore: she sinks, her hold goes into her wreck, and the voyage is over', () => {
  const { w, host, saved, connect } = setup();
  const a = connect();
  const p = a.se.player, s = p.ship;
  p.voyage.clear = true;
  p.profile.inventory.cargo = { pearls: 2 };
  a.se.close();
  assert.equal(host.abandon(TOKEN), true);
  assert.ok(s.sinking, 'she goes down');
  assert.equal(p.voyage.done.result, 'abandoned');
  assert.ok([...w.crates.values()].some((c) => c.wreck && c.items.pearls === 2), 'her hold lies in her wreck');
  assert.equal(host.away.size, 0);
  assert.equal(w.players.has(p.id), false);
  const prof = saved.get(TOKEN);
  assert.equal(prof.inventory.raid, null);
  assert.equal(prof.fleet.activeId, 'starter');
  assert.equal(host.abandon(TOKEN), false, 'only once');
});

test('a voyage that ends while the captain is away is lost, and they hear of it when they next come ashore', () => {
  const { w, host, saved, connect } = setup();
  const a = connect();
  a.se.player.voyage.clear = true;
  a.se.close();
  w.t = w.endsAt - 0.5;
  run(host, 1);
  assert.equal(host.away.size, 0);
  const prof = saved.get(TOKEN);
  assert.equal(prof.whileAway.result, 'lost');
  assert.equal(prof.inventory.raid, null);
  const home = new World({});
  const q = home.join(prof);
  assert.equal(q.profile.whileAway, undefined);
  assert.ok(home.drain().some((e) => e.t === 'toast' && e.to === q.id && /While you were away/.test(e.text)));
});
