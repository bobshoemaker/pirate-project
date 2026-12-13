// A ship's company on her deck: who stands where, what they do, and how they thin out (src/client/deckcrew.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import manifest from '../assets/manifest.js';
import { Ship, windAt } from '../src/sim/ship.js';
import { ShipView } from '../src/client/view.js';
import { DeckCrew, mustered, deckLook, companyOf } from '../src/client/deckcrew.js';
import { carve, W, L, H } from '../src/client/men.js';

/** A crowd that only notes what it was asked for. */
const crowd = () => ({ stack: (look, pose, frame, x, y, z, heading) => ({ look, pose, frame, x, y, lift: z, heading }) });
/** A ship of a class and something to sail her in: a view's worth of fields, upright and still. */
function aboard(cls = 'frigate', id = 7) {
  const ship = new Ship(cls, 0, 0, 0, id);
  ship.sail = 0; ship.set = [0, 0];
  const view = { ship, x: 0, y: 0, heading: 0, roll: 0, pitch: 0, lift: 0, sunk: 0, rigs: ship.rigs.map((r) => ({ kind: r.kind, along: r.along, sim: r })) };
  return { ship, view, crew: new DeckCrew(view, crowd()) };
}
/** Run her crew for a while; gives every frame's stacks to `each`. */
function run(crew, seconds, each = () => {}, t0 = 0) {
  const dt = 1 / 30;
  for (let t = t0; t < t0 + seconds; t += dt) each(crew.update(dt, t), t);
}
const hulls = Object.entries(manifest).filter(([, m]) => m.crew);

test('deck crew: every hull lists a company the game can stand on her', () => {
  assert.ok(hulls.length >= 10, `${hulls.length} hulls with a crew`);
  for (const [name, m] of hulls) {
    assert.equal(m.bare, undefined, `${name}: the hull itself has nobody aboard, so no second copy of it`);
    assert.ok(['helm', 'captain'].includes(m.crew[0][4]), `${name}: her captain first`);
    assert.ok(m.crew.filter((c) => c[4] === 'lookout').length <= 1, `${name}: one lookout at most`);
    for (const c of m.crew) {
      assert.equal(c.length, 9, `${name}: ${JSON.stringify(c)}`);
      const [ax, fw, up, face, role, shirt, hat, aft, fore] = c;
      for (const v of [ax, fw, up, face, aft, fore]) assert.ok(Number.isFinite(v), `${name}: ${JSON.stringify(c)}`);
      assert.ok(['helm', 'captain', 'lookout', 'hand'].includes(role), `${name}: ${role}`);
      assert.ok(['white', 'red', 'blue', 'dark'].includes(shirt) && ['white', 'red', 'blue', 'dark'].includes(hat), `${name}: ${shirt}, ${hat}`);
      assert.ok(Math.abs(ax) <= m.hull.beam && Math.abs(fw) <= m.hull.length / 2 + 2 && up > 0, `${name}: he stands on her`);
      assert.ok(aft >= 0 && fore >= 0 && aft <= 4 && fore <= 4, `${name}: room to walk ${aft}, ${fore}`);
      if (role !== 'hand') assert.equal(aft + fore, 0, `${name}: the ${role} keeps his place`);
    }
  }
});

test('deck crew: as many are on deck as her crew allows, the captain last', () => {
  assert.equal(mustered(6, 100, 100), 6);
  assert.equal(mustered(6, 50, 100), 3);
  assert.equal(mustered(6, 1, 100), 1);
  assert.equal(mustered(6, 0, 100), 0);
  assert.equal(mustered(0, 50, 100), 0);
  const { ship, crew } = aboard();
  const n = manifest.frigate.crew.length;
  assert.equal(crew.update(0.03, 0).length, n);
  let before = n;
  for (const left of [0.8, 0.6, 0.4, 0.2, 0.01]) {
    ship.crew = Math.max(1, Math.round(ship.crewMax * left));
    const now = crew.update(0.03, 1).length;
    assert.ok(now <= before && now >= 1, `${left}: ${now} of ${n}`);
    before = now;
  }
  const last = crew.update(0.03, 2);
  assert.equal(last.length, 1);
  assert.equal(last[0].pose, 'aim', 'the one left is at the wheel');
  ship.crew = 0;
  assert.equal(crew.update(0.03, 3).length, 0, 'nobody on a ship with no crew');
  // at anchor in her cove the captain is ashore
  ship.crew = ship.crewMax; crew.captainAshore = true;
  const moored = crew.update(0.03, 4);
  assert.equal(moored.length, n - 1);
  assert.ok(moored.every((s) => s.pose !== 'aim'), 'nobody at the wheel');
});

test('deck crew: hands pace only the deck they have, and the rest keep their places', () => {
  for (const cls of ['frigate', 'trader', 'sloop']) {
    const { crew } = aboard(cls);
    const from = crew.hands.map((h) => h.fw);
    let walked = 0;
    run(crew, 120, (stacks) => {
      for (const h of crew.hands) assert.ok(h.fw >= h.lo - 1e-6 && h.fw <= h.hi + 1e-6, `${cls}: ${h.fw} outside ${h.lo}..${h.hi}`);
      walked += stacks.filter((s) => s.pose === 'walk').length;
    });
    assert.ok(walked > 0, `${cls}: somebody walked`);
    crew.hands.forEach((h, i) => { if (h.hi - h.lo < 1) assert.equal(h.fw, from[i], `${cls}: no room, so he stays`); });
  }
});

test('deck crew: they serve the guns of the side that is loading, haul on the sails, and fight boarders', () => {
  const { ship, crew } = aboard();
  const posesOf = (stacks) => stacks.map((s) => s.pose);
  const idle = new Set();
  run(crew, 20, (stacks) => posesOf(stacks).forEach((p) => idle.add(p)));
  assert.ok(!idle.has('load') && !idle.has('fight'), `at peace: ${[...idle]}`);

  // the port battery loading: the port hands (across < 0) turn to it, facing out to port; the starboard hands do not
  ship.reloadPort = 5;
  const seen = new Map();
  run(crew, 3, (stacks) => stacks.forEach((s, i) => { if (!seen.has(i)) seen.set(i, new Set()); seen.get(i).add(s.pose); }), 20);
  const shown = crew.update(1 / 30, 23.1);
  crew.hands.forEach((h, i) => {
    const poses = [...seen.get(i)];
    if (h.role === 'hand' && h.ax < -1) {
      assert.ok(poses.every((p) => p === 'load' || p === 'aim') && poses.includes('load'), `port hand: ${poses}`);
      assert.ok(Math.abs(shown[i].heading - Math.PI / 2) < 0.2, `he faces her port side: ${shown[i].heading}`);
    }
    if (h.role === 'hand' && h.ax > 1) assert.ok(!poses.includes('load'), `starboard hand: ${poses}`);
    if (h.role === 'helm') assert.deepEqual(poses, ['aim']);
  });
  ship.reloadPort = 0;

  // making sail: every hand hauls
  ship.sail = 2;
  const hauling = crew.update(1 / 30, 30);
  crew.hands.forEach((h, i) => { if (h.role === 'hand') assert.ok(['load', 'aim'].includes(hauling[i].pose), `hauling: ${hauling[i].pose}`); });
  ship.set = [1, 1];

  // boarded on the starboard side: the hands fight that way with a blade, the captain keeps the wheel
  crew.fight(-1, 40);
  const fighting = crew.update(0.2, 40.1);
  crew.hands.forEach((h, i) => {
    if (h.role === 'hand') { assert.equal(fighting[i].pose, 'fight'); assert.equal(fighting[i].look.arm, 'cutlass'); }
    if (h.role === 'helm') assert.equal(fighting[i].pose, 'aim');
  });
  assert.ok(!posesOf(crew.update(1 / 30, 42)).includes('fight'), 'and stop when it is over');
});

test('deck crew: the lookout goes with his mast, and nobody stands on a deck that is awash', () => {
  const { ship, view, crew } = aboard();
  const at = crew.hands.findIndex((h) => h.role === 'lookout');
  assert.ok(at > 0, 'a frigate has a lookout');
  const n = crew.update(0.03, 0).length;
  for (const r of ship.rigs) r.felled = true;
  assert.equal(crew.update(0.03, 1).length, n - 1, 'his mast is gone, and so is he');
  for (const r of ship.rigs) r.felled = false;
  view.sunk = 8;
  const left = crew.update(0.03, 2);
  assert.ok(left.length < n && left.every((s) => s.lift > 0), `${left.length} left as she goes down`);
  view.sunk = 40;
  assert.equal(crew.update(0.03, 3).length, 0);
});

test('deck crew: they are dressed by whom she sails for, each figure a size smaller than ashore', () => {
  assert.equal(companyOf({ faction: 'crown' }), 'navy');
  assert.equal(companyOf({ faction: 'garrison' }), 'navy');
  assert.equal(companyOf({ faction: 'trade' }), 'merchant');
  assert.equal(companyOf({ faction: 'pirate' }), 'pirate');
  const navy = deckLook('helm', 'red', 'dark', 'navy', 3), rover = deckLook('helm', 'red', 'dark', 'pirate', 3);
  assert.notEqual(navy.shirt, rover.shirt, 'a navy captain wears his own coat');
  assert.notEqual(navy.key, rover.key);
  assert.equal(deckLook('hand', 'white', 'red', 'pirate', 2).hat, 'scarf');
  assert.equal(deckLook('hand', 'white', 'red', 'navy', 2).hat, 'cap');
  assert.equal(deckLook('hand', 'white', 'red', 'navy', 2).key, deckLook('hand', 'white', 'red', 'navy', 7).key, 'few looks, so few textures');
  // the tallest of them, hat and all, stands no more than five art px (ten voxels) and two voxels across the body
  const tall = (a) => { let top = 0; for (let z = 0; z < H; z++) for (let i = 0; i < W * L; i++) if (a[(z * W * L + i) * 4 + 3]) top = z + 1; return top; };
  for (const [role, co] of [['helm', 'navy'], ['hand', 'pirate'], ['hand', 'merchant'], ['lookout', 'navy']]) {
    const look = deckLook(role, 'white', 'red', co, 1);
    assert.ok(look.small);
    assert.ok(tall(carve(look, 'stand', 0)) <= 10, `${role}: ${tall(carve(look, 'stand', 0))} voxels tall`);
  }
  // her people change their dress with her colors
  const { ship, crew } = aboard();
  ship.faction = 'pirate';
  const a = crew.update(0.03, 0)[0].look.key;
  ship.faction = 'crown';
  assert.notEqual(crew.update(0.03, 1)[0].look.key, a);
});

test('deck crew: a ship view carries her company and draws them with her', () => {
  const ship = new Ship('brig', 100, 50, 1, 3);
  const bare = new ShipView(ship, {});
  assert.equal(bare.crew, null);
  const view = new ShipView(ship, {}, crowd());
  view.animate(1 / 30, 0, windAt(0));
  const n = manifest.brig.crew.length;
  assert.equal(view.crew.stacks.length, n);
  assert.equal(view.stacks.length, bare.stacks.length + n);
  // each stands within her length of her, and heels as she does
  for (const s of view.crew.stacks) {
    assert.ok(Math.hypot(s.x - view.x, s.y - view.y) < manifest.brig.hull.length, 'aboard her');
    assert.equal(s.roll, view.roll);
    assert.equal(s.tiltHeading, view.heading);
  }
});

test('deck crew: a war canoe is paddled, a man sitting at each paddle in time with its stroke', () => {
  const ship = new Ship('piragua', 0, 0, 0, 5);
  const view = new ShipView(ship, {}, crowd());
  const locks = manifest.piragua.oars.locks;
  view.animate(1 / 30, 0, windAt(0));
  const paddlers = view.crew.hands.filter((h) => h.role === 'paddler');
  assert.equal(paddlers.length, locks.length, 'one at each paddle');
  assert.equal(view.crew.hands.filter((h) => h.role === 'hand').length, 0);
  for (const h of paddlers) {
    const [al, ac] = locks[h.lock];
    assert.ok(Math.abs(h.ax) < Math.abs(ac) && Math.sign(h.ax) === Math.sign(ac), 'inboard of his paddle, on its side');
    assert.ok(Math.abs(h.fw - al) < 1.5);
  }
  // under way, they all paddle facing her bow, each on his own side, and their frames go round with her paddles' stroke
  ship.speed = 30;
  const frames = new Set();
  for (let t = 0; t < 3; t += 1 / 30) {
    view.animate(1 / 30, t, windAt(0));
    const on = view.crew.stacks.filter((s) => s.pose === 'paddle');
    assert.equal(on.length, locks.length);
    for (const s of on) { assert.ok(Math.abs(wrapped(s.heading - view.heading)) < 0.05); frames.add(s.frame); }
  }
  assert.deepEqual([...frames].sort(), [0, 1, 2, 3, 4, 5, 6, 7], 'both sides, the whole stroke');
  // with half her crew gone, half her paddles are drawn
  const all = []; view.oarPoints(all);
  ship.crew = ship.crewMax / 2;
  view.animate(1 / 30, 4, windAt(0));
  const some = []; view.oarPoints(some);
  assert.equal(view.oarsManned.size, view.crew.stacks.filter((s) => s.pose === 'paddle').length);
  assert.ok(some.length < all.length * 0.7 && some.length > 0, `${some.length} of ${all.length} paddle dots`);
  // a xebec's sweeps are worked below: nobody at them
  const xebec = new ShipView(new Ship('xebec', 0, 0, 0, 6), {}, crowd());
  assert.equal(xebec.crew.hands.filter((h) => h.role === 'paddler').length, 0);
});
const wrapped = (a) => Math.atan2(Math.sin(a), Math.cos(a));
