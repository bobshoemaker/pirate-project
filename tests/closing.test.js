// Late in a voyage the ways out close one by one till two are left, so the last captains out crowd into them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage, EXIT_TIME, KEEP_OPEN } from '../src/sim/voyage.js';
import { MAPS } from '../src/sim/maps.js';
import { DT } from '../src/sim/ship.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false };
const run = (w, seconds, each = () => {}) => { const out = []; for (let i = 0; i < seconds / DT; i++) { each(); w.tick(); out.push(...w.drain()); } return out; };
const hold = (s, x, y) => { s.x = x; s.y = y; s.speed = 0; s.sail = 0; s.set = [0, 0]; };

test('all the ways out but two close in the last minutes, each warned a minute before', () => {
  assert.equal(KEEP_OPEN, 2);
  for (const m of MAPS) assert.ok(m.edges.length >= 3, `${m.name}: at least three ways out, so one can close`);
  const w = new Voyage('strait', polys, quiet);
  const n = w.edges.length;
  assert.ok(n >= 3);
  const shut = w.edges.filter((e) => Number.isFinite(e.shut)).map((e) => w.endsAt - e.shut).sort((a, b) => b - a);
  assert.equal(shut.length, n - KEEP_OPEN, 'two are left open');
  assert.ok(shut[0] <= 420 && shut[0] >= 180, 'the first closes 3 to 7 minutes from the end');
  assert.ok(shut[shut.length - 1] >= 90, 'the last no later than a minute and a half from it');
  // skip to just before the first warning
  w.t = w.endsAt - shut[0] - 65;
  const first = w.edges.find((e) => Math.abs(w.endsAt - e.shut - shut[0]) < 1);
  let ev = run(w, 10);
  assert.ok(ev.some((e) => e.t === 'news' && e.text.includes(first.name) && /one minute/.test(e.text)), 'warned');
  const word = ev.find((e) => e.t === 'edges');
  assert.ok(word?.all && word.edges.find((e) => e.id === first.id).warned);
  assert.equal(first.closed, false);
  ev = run(w, 60);
  assert.ok(first.closed);
  assert.ok(ev.some((e) => e.t === 'news' && e.text.startsWith(`${first.name} is closed`)));
  assert.equal(w.voyageInfo().edges.find((e) => e.id === first.id).closed, true, 'a captain joining now is told');
  // and by the end two are open
  w.t = w.endsAt - 20;
  run(w, 1);
  assert.equal(w.edges.filter((e) => !e.closed).length, KEEP_OPEN);
});

test('a closed way out is no way out, and one closing under her stops her count', () => {
  const w = new Voyage('strait', polys, quiet);
  const p = w.join({ name: 'Anne', gold: 100 });
  p.voyage.clear = true;
  const e = w.edges.find((o) => Number.isFinite(o.shut));
  // counting in it when it shuts: turned away
  w.t = e.shut - 3;
  let ev = run(w, 2, () => hold(p.ship, e.x, e.y));
  assert.ok(p.voyage.exit && p.voyage.exit.id === e.id, 'counting');
  ev = run(w, 3, () => hold(p.ship, e.x, e.y));
  assert.ok(e.closed);
  assert.ok(ev.some((x) => x.t === 'toast' && x.to === p.id && x.text.startsWith(`${e.name} is closed!`)));
  ev = run(w, EXIT_TIME + 2, () => hold(p.ship, e.x, e.y));
  assert.equal(p.voyage.done, null, 'still on the chart');
  assert.equal(p.voyage.exit, null);
  // one left open still lets her out
  const open = w.edges.find((o) => !Number.isFinite(o.shut));
  run(w, EXIT_TIME + 1, () => hold(p.ship, open.x, open.y));
  assert.equal(p.voyage.done?.result, 'escaped');
});

test('a short voyage keeps its closings inside it', () => {
  const w = new Voyage('strait', polys, { ...quiet, minutes: 2 });
  for (const e of w.edges) if (Number.isFinite(e.shut)) assert.ok(e.shut >= w.length * 0.5 - 1);
  const none = new Voyage('strait', polys, { ...quiet, closings: false });
  assert.ok(none.edges.every((e) => !Number.isFinite(e.shut)));
});
