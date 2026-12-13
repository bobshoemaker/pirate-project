// A boarding someone else comes upon: the fight is pressed home under fire, the far side's guns still work, the wreck
// of a ship sunk under her boarder is the boarder's first, and cutting loose gets her moving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { DT } from '../src/sim/ship.js';
import { MIN_ROUNDS, CLAIM_TIME, shoveTop } from '../src/sim/boarding.js';
import { lootBlocked } from '../src/sim/inventory.js';

/** A captain at sea alongside a crippled merchantman, boarding her, run on until lashed; and a second captain near. */
function staged({ rival = true } = {}) {
  const w = new World({ freeRoam: true, debug: true, npcs: { trader: 0, navy: 0, raider: 0 } });
  const p = w.join({ name: 'Anne' });
  p.inside = false; w.ships.set(p.ship.id, p.ship);
  let q = null;
  if (rival) {
    q = w.join({ name: 'Mary' });
    q.inside = false; w.ships.set(q.ship.id, q.ship);
    q.ship.x = p.ship.x + 400; q.ship.y = p.ship.y;
  }
  w.command(p.id, { c: 'debugBoardable', role: 'trader' });
  w.command(p.id, { c: 'board' });
  const b = [...w.boardings.values()][0];
  assert.ok(b, 'the boarding began');
  for (let t = 0; t < 10 && !b.lashed; t += DT) w.tick();
  assert.ok(b.lashed, 'lashed on');
  return { w, p, q, b, a: p.ship, d: b.d };
}

/** Seconds the boarding runs on from now, ticking the world. */
function runOut(w, b, most = 40) {
  let t = 0;
  while (w.boardings.has(b.a.id) && t < most) { w.tick(); t += DT; }
  return t;
}

test('a boarding nobody interferes with runs its full minimum; one fired into by a third ship is pressed home', () => {
  const calm = [], harried = [];
  for (let n = 0; n < 8; n++) {
    const { w, b } = staged({ rival: false });
    calm.push(runOut(w, b));
  }
  for (let n = 0; n < 8; n++) {
    const { w, q, b, d } = staged();
    w.struck(d, { from: q.ship });
    harried.push(runOut(w, b));
    assert.ok(b.harried, 'the fight knows it is under fire');
  }
  calm.sort((x, y) => x - y); harried.sort((x, y) => x - y);
  // the first blows come as the planks go across (0.7 s), then a round every two seconds
  assert.ok(calm[0] >= 0.7 + (MIN_ROUNDS - 1) * 2 - 0.1, `left alone it runs its minimum (shortest ${calm[0].toFixed(1)} s)`);
  assert.ok(harried[4] < calm[0] - 3, `under fire it is over sooner (median ${harried[4].toFixed(1)} s, calm shortest ${calm[0].toFixed(1)} s)`);
});

test("the boarder's own hits and her own prizes' do not count as interference", () => {
  const { w, p, q, b, a, d } = staged();
  w.struck(d, { from: a });
  q.ship.prizeOf = p.id;           // stands in for one of her prizes
  w.struck(a, { from: q.ship });
  w.tick();
  assert.ok(!b.harried);
});

test('lashed, she fires the far side at half the rate but not the side against the other ship', () => {
  const { w, p, a } = staged();
  w.command(p.id, { c: 'debugAmmo' });
  const against = w.lashedSide(a), far = -against;
  assert.ok(against === 1 || against === -1);
  const aim = { range: 200, trav: 0 };
  assert.match(w.fireBroadsides(a, [against], aim), /lashed to her/);
  assert.equal(w.fireBroadsides(a, [far], aim), null);
  assert.ok(Math.abs(a.reloadOf(far) - 2 * a.reloadTime) < 1e-6, 'the far side reloads at half speed');
  assert.ok(a.reloadOf(against) <= 0, 'the side against her did not fire');
  // unaimed, both sides asked for: only the far one could have gone
  assert.equal(w.fireBroadsides(a), null);
});

test('a ship sunk under her boarder leaves crates the boarder alone can search for a while', () => {
  const { w, p, q, b, d } = staged();
  w.struck(d, { from: q.ship });
  d.hull = 0; d.founder(w.env);
  for (let t = 0; t < 1 && w.boardings.has(b.a.id); t += DT) w.tick();
  assert.ok(!w.boardings.has(b.a.id), 'the boarding ends as she goes down');
  w.onSinking(d);
  const crates = [...w.crates.values()].filter((c) => c.claim);
  assert.ok(crates.length >= 1, 'her crates are claimed');
  const c = crates[0];
  assert.equal(c.claim.uid, p.profile.uid);
  // both alongside and hove to
  for (const s of [p.ship, q.ship]) { s.x = c.x + 5; s.y = c.y; s.speed = 0; }
  assert.equal(lootBlocked(p, c, w.t), null, 'the boarder may search it');
  assert.match(lootBlocked(q, c, w.t), /Anne's boarders have first claim/);
  assert.equal(lootBlocked(q, c, w.t + CLAIM_TIME + 1), null, 'and anyone may, once the claim runs out');
});

test('a ship sunk long after the boarding ended is nobody’s in particular', () => {
  const { w, p, b, d } = staged({ rival: false });
  w.command(p.id, { c: 'board' });          // cut loose
  assert.ok(!w.boardings.has(b.a.id));
  for (let t = 0; t < 8; t += DT) w.tick();
  d.hull = 0; d.founder(w.env);
  w.onSinking(d);
  assert.equal([...w.crates.values()].filter((c) => c.claim).length, 0);
});

test('cutting loose, she shoves off with way on her, her head turned away from the other ship', () => {
  const { w, p, a, d } = staged({ rival: false });
  const before = a.heading, toward = (h) => Math.cos(h) * (d.x - a.x) + Math.sin(h) * (d.y - a.y);
  a.speed = 0;
  w.command(p.id, { c: 'board' });
  assert.ok(a.speed >= 0.45 * shoveTop(a) - 1e-9 && a.speed > 15, `she has way on (${a.speed.toFixed(1)} px/s)`);
  assert.ok(toward(a.heading) < toward(before), 'her head goes away from the other ship');
  assert.ok(!a.held && !a.lashed);
});
