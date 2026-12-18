// A captain's first light bump into a ship is taken for a mishap, not an attack: no grudge, no fight, no outlawry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { collide } from '../src/sim/collide.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
const wait = (w, seconds) => { w.t += seconds; };
const toasts = (w, to) => w.drain().filter((e) => e.t === 'toast' && e.to === to).map((e) => e.text);
const feeds = (w, to) => w.drain().filter((e) => e.t === 'feed' && e.to === to).map((e) => e.text);

function two() {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const a = w.join({ name: 'Anne', gold: 100 }), b = w.join({ name: 'Bart', gold: 100 });
  w.drain();
  return { w, a, b };
}
const attacked = (w, s, by) => s.aggro?.by === by.id;

test('bump: a first light bump does its harm but starts no fight, and the captain is warned once', () => {
  const { w, a, b } = two();
  const hull = b.ship.hull;
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  assert.ok(b.ship.hull < hull, 'the harm is done all the same');
  assert.ok(!attacked(w, b.ship, a.ship) && !w.engaged(a.ship) && !w.engaged(b.ship), 'no grudge and no fight');
  const said = w.drain();
  assert.deepEqual(said.filter((e) => e.t === 'toast' && e.to === a.id).map((e) => e.text), ["You ran into the " + b.ship.name + ". Do it again and she'll take it as an attack"]);
  assert.ok(!said.some((e) => e.t === 'feed' && e.to === a.id && /Rammed/.test(e.text)), 'no boast of ramming her');
  assert.ok(said.some((e) => e.t === 'feed' && e.to === b.id && /ran into us/.test(e.text)), 'she hears who ran into her');
  // a bounce and a second knock in the same collision: still the one mishap, and no second warning
  wait(w, 1);
  w.rammed(b.ship, a.ship, 1.6, 'side', 10, a.ship);
  assert.ok(!attacked(w, b.ship, a.ship));
  assert.deepEqual(toasts(w, a.id), []);
});

test('bump: a second collision with the same ship within two minutes is an attack', () => {
  const { w, a, b } = two();
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  wait(w, 30);
  w.rammed(b.ship, a.ship, 2, 'side', 15, a.ship);
  assert.ok(attacked(w, b.ship, a.ship) && w.engaged(a.ship) && w.engaged(b.ship));
});

test('bump: after two minutes clear of her, a light bump is a mishap again', () => {
  const { w, a, b } = two();
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  wait(w, 121);
  w.drain();
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  assert.ok(!attacked(w, b.ship, a.ship));
  assert.equal(toasts(w, a.id).length, 1, 'warned afresh');
});

test('bump: the grace is per ship: a first bump into another ship is its own mishap', () => {
  const { w, a, b } = two();
  const c = w.join({ name: 'Cora', gold: 100 });
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  wait(w, 10);
  w.rammed(c.ship, a.ship, 3, 'side', 20, a.ship);
  assert.ok(!attacked(w, b.ship, a.ship) && !attacked(w, c.ship, a.ship));
});

test('bump: knocks in one collision that add up to a heavy blow are an attack', () => {
  const { w, a, b } = two();
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  wait(w, 1);
  w.rammed(b.ship, a.ship, 3, 'side', 20, a.ship);
  assert.ok(attacked(w, b.ship, a.ship));
});

test('bump: a heavy blow is always an attack, even the first', () => {
  const { w, a, b } = two();
  w.rammed(b.ship, a.ship, 6, 'side', 40, a.ship);
  assert.ok(attacked(w, b.ship, a.ship) && w.engaged(a.ship));
  assert.ok(feeds(w, a.id).some((t) => /Rammed the/.test(t)));
});

test('bump: a blow of an iron ram is always an attack, even a light first one', () => {
  const { w, a, b } = two();
  w.rammed(b.ship, a.ship, 2, 'side', 15, a.ship, true);
  assert.ok(attacked(w, b.ship, a.ship));
});

test('bump: between ships already fighting, a bump is part of the fight', () => {
  const { w, a, b } = two();
  w.struck(a.ship, { from: b.ship });       // she fired on Anne first
  wait(w, 5);
  w.drain();
  w.rammed(b.ship, a.ship, 2, 'side', 15, a.ship);
  assert.ok(attacked(w, b.ship, a.ship));
  assert.deepEqual(toasts(w, a.id), [], 'no talk of a mishap');
});

test('bump: a Crown captain who bumps a merchantman once is no outlaw; twice, an outlaw', () => {
  const { w, a } = two();
  a.ship.faction = 'crown';
  // a merchantman: a ship with no captain, of the trade
  const merchant = w.join({ name: 'Mer', gold: 0 }).ship;
  merchant.owner = null; merchant.faction = 'trade';
  w.rammed(merchant, a.ship, 3, 'side', 20, a.ship);
  assert.ok(!(a.ship.outlawUntil > w.t), 'a mishap is no piracy');
  wait(w, 20);
  w.rammed(merchant, a.ship, 3, 'side', 20, a.ship);
  assert.ok(a.ship.outlawUntil > w.t, 'running into her again is');
});

test('bump: an NPC that runs into the ship it is hunting is attacking, as before', () => {
  const { w, a, b } = two();
  const hunter = b.ship;
  hunter.owner = null;
  hunter.ai = { target: a.ship.id, hunting: true };
  w.rammed(a.ship, hunter, 3, 'side', 20, hunter);
  assert.ok(attacked(w, a.ship, hunter));
});

test('bump: the collision says whether it was an iron ram that struck', () => {
  const { w, a, b } = two();
  const blow = (ram) => {
    const s = a.ship, o = b.ship;
    s.stats = { ...s.stats, ram };
    s.x = 0; s.y = 0; s.heading = 0; s.speed = 60;
    o.x = s.half + o.info.beam * 0.5; o.y = 0; o.heading = Math.PI / 2; o.speed = 0;
    const got = [];
    collide([s, o], () => [s, o], 10, new Map(), () => {}, (x, by, pts, part, other, close, iron) => { if (x === o) got.push(iron); }, () => {});
    return got[0];
  };
  assert.equal(blow(0), false);
  assert.equal(blow(1), true);
});
