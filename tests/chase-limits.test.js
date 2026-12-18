// A chase has its limits: an escort keeps near her charge, and a patrol lets go of a ship she can't come up with.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { DT } from '../src/sim/ship.js';
import { ESCORT_LEASH, CHASE_IDLE, CHASE_REACH, CHASE_REST } from '../src/sim/ai.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false, closings: false };
function atSea() {
  const w = new Voyage('strait', polys, quiet);
  const p = w.join({ name: 'Anne', loadout: { cls: 'brig', battery: 'light', upgrades: [] } });
  p.voyage.clear = true;
  w.inSight = null;                       // clear weather: no fog bank to lose anyone in
  p.ship.x += 300; p.ship.speed = 0; p.ship.sail = 0;
  return { w, p };
}
function npc(w, p, role, dx, dy = 0) {
  const m = w.spawnNpc(role);
  Object.assign(m, { x: p.ship.x + dx, y: p.ship.y + dy, speed: 0, sail: 0 });
  m.ai.route = null; m.ai.patrol = { x: m.x, y: m.y };
  w.index();
  return m;
}
// she keeps just out of the patrol's reach, `gap` off her, and the patrol gets no nearer (nor goes far: the distance a
// chase covers is a test of its own)
const keepOff = (s, from, gap) => {
  from.home ??= { x: from.x, y: from.y };
  from.x = from.home.x; from.y = from.home.y; from.speed = 0;
  s.x = from.x + gap; s.y = from.y; s.speed = 0; s.sail = 0;
};
const run = (w, seconds, each = () => {}) => { const said = []; for (let i = 0; i < seconds / DT; i++) { each(); w.tick(); said.push(...w.drain().filter((e) => e.t === 'feed').map((e) => e.text)); } return said; };
const after = (m, s) => m.ai.target === s.id;

test('chase: a patrol that never comes up with her lets her go, says so, and leaves her be a while', () => {
  const { w, p } = atSea();
  const m = npc(w, p, 'navy', 600);
  const s = p.ship;
  run(w, 3, () => keepOff(s, m, 600));
  assert.ok(after(m, s), 'the garrison sets after a captain in sight');
  const said = run(w, CHASE_IDLE, () => keepOff(s, m, 600));
  assert.ok(!after(m, s), 'given up');
  assert.ok(said.some((t) => t === `The ${m.name} breaks off the chase`));
  run(w, CHASE_REST - 10, () => keepOff(s, m, 600));
  assert.ok(!after(m, s), 'and leaves her be, close as she is');
  // (in a fog bank she may not make her out at once)
  let again = false;
  run(w, 40, () => { keepOff(s, m, 600); again ||= after(m, s); });
  assert.ok(again, 'until the rest is over');
});

test('chase: firing on her, or on a ship near her, takes the chase up again at once', () => {
  for (const near of [false, true]) {
    const { w, p } = atSea();
    const m = npc(w, p, 'navy', 600), other = npc(w, p, 'trader', 600, 200);
    const s = p.ship;
    run(w, CHASE_IDLE + 3, () => { keepOff(s, m, 600); other.x = m.x; other.y = m.y + 200; other.speed = 0; });
    assert.ok(!after(m, s));
    w.struck(near ? other : m, { from: s });
    // (at once, unless she has lost her in a fog bank)
    let again = false;
    run(w, 10, () => { keepOff(s, m, 600); other.x = m.x; other.y = m.y + 200; other.speed = 0; again ||= after(m, s); });
    assert.ok(again, near ? 'a ship near her was fired on' : 'she was fired on');
  }
});

test('chase: while they are still trading hits, the chase goes on', () => {
  const { w, p } = atSea();
  const m = npc(w, p, 'navy', 600);
  const s = p.ship;
  let t = 0;
  run(w, CHASE_IDLE * 2, () => { keepOff(s, m, 600); if ((t += DT) > 30) { t = 0; w.struck(s, { from: m }); } });
  assert.ok(after(m, s));
});

test('chase: one that has drawn her far from where it began ends sooner', () => {
  const { w, p } = atSea();
  const m = npc(w, p, 'navy', 600);
  const s = p.ship;
  run(w, 3, () => keepOff(s, m, 600));
  assert.ok(after(m, s));
  // as if she had been led a long way off since it began
  m.ai.chase.x = m.x - CHASE_REACH - 10;
  run(w, 10, () => keepOff(s, m, 600));
  assert.ok(after(m, s), 'not while hits were just traded: none yet, but it is only begun');
  run(w, 10, () => keepOff(s, m, 600));
  assert.ok(!after(m, s), 'given up well before CHASE_IDLE');
});

test('chase: a Crown hunter sent after her quarry never lets go', () => {
  const { w, p } = atSea();
  const m = npc(w, p, 'navy', 600);
  const s = p.ship;
  m.ai.quarry = s.id;
  run(w, CHASE_IDLE * 1.5, () => keepOff(s, m, 600));
  assert.ok(after(m, s));
});

test('chase: an escort chases no one far from her charge, and comes on again if they come back at it', () => {
  const { w, p } = atSea();
  const s = p.ship;
  const ward = npc(w, p, 'trader', 0, 0);
  const e = npc(w, p, 'navy', 0, 0);
  e.ai = { role: 'escort', ward: ward.id, station: 1 };
  ward.ai.hove = true;                    // she is sailed by the test, not by her own captain
  // the merchantman sails on her way, across the wind, the captain keeping abeam of her `off` away on the side away from
  // the escort's station; the escort starts on her station
  const h = Math.atan2(w.wind.y, w.wind.x) + Math.PI / 2, fx = Math.cos(h), fy = Math.sin(h);
  ward.x = s.x - 600; ward.y = s.y; ward.heading = h;
  e.x = ward.x - fx * 150 - fy * 80; e.y = ward.y - fy * 150 + fx * 80; e.heading = h; e.speed = 20;
  let off = ESCORT_LEASH + 250;
  const sail = () => {
    ward.x += fx * 20 * DT; ward.y += fy * 20 * DT; ward.heading = h; ward.speed = 20; ward.sail = 1; ward.aggro = null;
    s.x = ward.x + fy * off; s.y = ward.y - fx * off; s.heading = h; s.speed = 20; s.sail = 0;
    e.aggro = { by: s.id, t: w.t };       // she keeps firing on the escort
  };
  const gap = () => Math.hypot(e.x - s.x, e.y - s.y);
  const start = gap();
  let closest = start;
  const said = run(w, 20, () => { sail(); closest = Math.min(closest, gap()); });
  assert.ok(closest > start - 60, `she doesn't go after her, fired on from out past the leash (${Math.round(start)} to ${Math.round(closest)})`);
  assert.equal(said.filter((t) => t === `The ${e.name} turns back to her charge`).length, 1, 'told once');
  // the captain comes in on the merchantman: she turns on her (as soon as she is within ESCORT_RETURN of the leash)
  assert.equal(e.ai.turnedBack, s.id);
  off = ESCORT_LEASH * 0.9;
  run(w, 2, sail);
  assert.equal(e.ai.turnedBack, s.id, 'not at the edge of the leash: she does not flit to and fro across it');
  off = 250;
  run(w, 1, sail);
  assert.equal(e.ai.turnedBack, null, 'she comes at her');
});
