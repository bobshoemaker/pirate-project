// The animals of the open sea (src/client/sealife.js): where each may turn up, that their motion is
// smooth and ends, that what is painted stays in its box, and that gunfire sends them off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SeaLife, Painter, KINDS, habitat, leapCurve, SHEET_W } from '../src/client/sealife.js';
import { DiscBatch } from '../src/renderer.js';

const finite = (...a) => { for (const v of a) if (typeof v === 'number') assert.ok(Number.isFinite(v), `not a number: ${a}`); };
function fakeFx() {
  const fx = { foam: [], drops: 0, mists: 0, jets: 0 };
  fx.drop = (...a) => { finite(...a); fx.drops++; };
  fx.mist = (...a) => { finite(...a); fx.mists++; if (a[8]) fx.jets++; };
  return fx;
}
// open sea everywhere, `coast` art px from the land
const sea = (coast = 2000) => ({ frame: { w: 20000, h: 20000 }, dist: () => coast });
const renderer = { w: 640, h: 400, mid: [320, 200], project: (cam, x, y, z = 0) => [320 + (x - cam.x), 200 + (y - cam.y) * 0.75 - z] };
const SUN = { x: -0.96, y: -0.26 };
function world(coast) {
  const fx = fakeFx(), said = [], life = new SeaLife(fx, (name, x, y) => { finite(x, y); said.push(name); });
  const env = { cam: { x: 5000, y: 5000, angle: 0.4 }, w: 640, h: 400, chart: sea(coast), wind: { x: 1, y: 0 }, ships: [{ x: 5000, y: 5000, vx: 0, vy: 0 }], me: null, haunts: () => [] };
  const batches = { under: new DiscBatch(), shadows: new DiscBatch(), foam: new DiscBatch() };
  life.next = 1e9;
  life.update(1 / 60, env);
  return { fx, life, env, batches, said };
}
function run(w, seconds, each) {
  for (let i = 0; i < seconds * 30; i++) {
    w.life.update(1 / 30, w.env);
    for (const b of Object.values(w.batches)) b.clear();
    const sheet = w.life.draw(renderer, w.env.cam, SUN, w.batches);
    for (const q of sheet.sprites) {
      assert.ok(q.x >= 0 && q.y >= 0 && q.w > 0 && q.h > 0 && q.ax >= 0 && q.ay >= 0 && q.ax + q.w <= SHEET_W && q.ay + q.h <= sheet.rows, 'a picture off the sheet');
      assert.ok(q.x + q.w <= renderer.mid[0] * 4 && q.y + q.h <= renderer.mid[1] * 4, 'a picture off the screen');
    }
    for (const b of Object.values(w.batches)) for (let k = 0; k < b.count * 8; k++) assert.ok(Number.isFinite(b.data[k]), 'a disc that is not a number');
    if (each) each(sheet, i / 30);
  }
}

test('a run of leaps is one smooth curve: out of the water for each, under it between and after', () => {
  const hs = [12, 2, 16, 9], cur = leapCurve(hs);
  let last = cur.z(-0.6), peak = 0, peaks = [], up = false;
  for (let t = -0.6; t <= cur.T + 0.2; t += 1 / 480) {
    const z = cur.z(t);
    assert.ok(Math.abs(z - last) < 0.5, `a jump at ${t}`);
    if (z > 0) { up = true; peak = Math.max(peak, z); } else if (up) { peaks.push(peak); peak = 0; up = false; }
    last = z;
  }
  assert.equal(peaks.length, hs.length);
  peaks.forEach((p, i) => assert.ok(Math.abs(p - hs[i]) < 0.2, `leap ${i} rose ${p}, not ${hs[i]}`));
  assert.ok(cur.z(-1) < -5 && cur.z(cur.T + 1) < -5, 'she starts and ends well under');
});

test('whales and rays keep well away from the land; gulls gather by it', () => {
  const ids = (d, h) => habitat(d, h).map((k) => k.id);
  assert.deepEqual(ids(10), []);
  assert.deepEqual(ids(40), ['gulls']);
  assert.ok(ids(120).includes('dolphins') && ids(120).includes('turtle') && !ids(120).includes('blow') && !ids(120).includes('breach') && !ids(120).includes('ray'));
  assert.equal(ids(1000).length, KINDS.length);
  const w = (d, h, id) => habitat(d, h).find((k) => k.id === id).w;
  assert.ok(w(200, false, 'gulls') > w(2000, false, 'gulls'), 'more gulls inshore');
  assert.ok(w(2000, true, 'gulls') > w(2000, false, 'gulls'), 'and over a wreck or a settlement');
  assert.ok(w(1000, false, 'breach') < w(1000, false, 'dolphins') / 5, 'a breach is a rare sight');
});

test('a body is painted above the water only, inside its box, and shows dark under it', () => {
  const G = new Painter(), under = new DiscBatch(), shadows = new DiscBatch();
  const view = { cx: 0, cy: 0, cos: 1, sin: 0, m0: 100, m1: 100, sw: 200, sh: 200 };
  const pal = { b: 1, bd: 1, hi: 1, f: 2, fd: 2, v: 3, vd: 3, t1: 0.18, t2: -0.28 };
  G.start(view, SUN, under, shadows);
  assert.ok(G.open([[0, 0, 0]], 12));
  G.ball(0, 0, 0, 8, [0, 0, 1], pal);                 // half in, half out
  const q = G.sprites[0];
  let n = 0, low = 0;
  for (let y = 0; y < G.rows; y++) for (let x = 0; x < SHEET_W; x++) if (G.px[y * SHEET_W + x]) {
    n++;
    assert.ok(x >= q.ax && x < q.ax + q.w && y >= q.ay && y < q.ay + q.h, 'paint outside the box');
    if (y - q.ay + q.y > 100 + 8 * 0.61) low++;        // lower on the screen than her waterline can be seen
  }
  assert.ok(n > 60 && n < 3.15 * 64, `painted ${n} texels`);
  assert.equal(low, 0, 'painted under the water');
  assert.equal(under.count, 1);
  assert.equal(shadows.count, 0);
  G.ball(40, 0, 30, 4, [0, 0, 1], pal);               // one in the air: a shadow, nothing dark in the water
  assert.equal(under.count, 1);
  assert.equal(shadows.count, 1);
  // off the screen: no box, and the next frame starts from a clean sheet
  assert.equal(G.open([[5000, 0, 0]], 12), false);
  G.start(view, SUN, under, shadows);
  assert.equal(G.rows, 0);
  assert.ok(G.px.subarray(0, 64 * SHEET_W).every((v) => v === 0));
});

for (const K of KINDS) {
  test(`${K.id}: comes, does its turn and goes, with nothing amiss on the way`, () => {
    const w = world();
    const th = w.life.spawn(K.id, { x: 5060, y: 5040, h: 0.3 });
    assert.equal(th.kind, K.id);
    let painted = 0;
    run(w, 60, (sheet) => { painted += sheet.sprites.length; });
    assert.equal(w.life.things.length, 0, 'still there after a minute');
    assert.ok(painted > 20, 'never seen');
    if (K.id !== 'gulls') assert.ok(w.fx.foam.length + w.fx.drops > 5, 'left the water undisturbed');
    for (const f of w.fx.foam) finite(f.x, f.y, f.r0, f.r1, f.life, f.k);
    if (K.id === 'breach') assert.ok(w.fx.jets > 30 && w.said.includes('splash'), 'a breach with no splash');
    if (K.id === 'blow') assert.ok(w.fx.mists - w.fx.jets > 100, 'a whale with no breath');
  });
}

test('they turn up only where there is room, a few at a time, and not while the guns are firing', () => {
  const land = world(-50);
  assert.equal(land.life.spawn(), null, 'something on dry land');
  const inshore = world(60);
  for (let i = 0; i < 30; i++) { const th = inshore.life.spawn(); if (th) assert.ok(th.kind === 'gulls' || th.kind === 'turtle', `${th.kind} too close inshore`); }
  const w = world();
  for (let i = 0; i < 40; i++) w.life.spawn();
  assert.equal(w.life.things.filter((t) => t.kind === 'gulls').length, 1, 'one flock at a time');
  for (const th of w.life.things) {
    if (th.kind === 'gulls') continue;
    const p = th.pos(); assert.ok(Math.hypot(p[0] / 2 - 5000, p[1] / 2 - 5000) > 25, `${th.kind} under our keel`);
  }
  // left to itself: something within the minute, never a crowd
  const q = world(); q.life.next = 5;
  let most = 0;
  run(q, 90, () => { most = Math.max(most, q.life.things.length); });
  assert.ok(most >= 1 && most <= 4, `${most} at once`);
  // gunfire: a whale not yet up stays down, the turtle dives, the birds make off, and nothing new comes
  const g = world();
  g.life.spawn('blow', { x: 5100, y: 5050, h: 0 }); g.life.spawn('turtle', { x: 5050, y: 5080, h: 0 }); g.life.spawn('gulls', { x: 5050, y: 5000 });
  run(g, 0.5);
  g.life.scare(5010, 5000);
  assert.deepEqual(g.life.things.map((t) => t.kind).sort(), ['gulls', 'turtle']);
  g.life.next = 0.1;
  run(g, 5);
  assert.ok(!g.life.things.some((t) => t.kind !== 'gulls' && t.kind !== 'turtle'), 'something came up among the guns');
  run(g, 30);
  assert.ok(!g.life.things.some((t) => t.kind === 'turtle'), 'the turtle stayed up');
  // far-off guns trouble nothing
  const far = world(); far.life.spawn('blow', { x: 5100, y: 5050, h: 0 }); far.life.scare(9000, 9000);
  assert.equal(far.life.things.length, 1);
});

test('a pod keeps a moving ship company, and the cove is left empty', () => {
  const w = world();
  w.env.me = { x: 5000, y: 5000, heading: 0.2, speed: 40 };
  let rode = 0;
  for (let i = 0; i < 200 && !rode; i++) {
    const th = w.life.spawn('dolphins');
    const p = th.pos(), dx = p[0] / 2 - 5000, dy = p[1] / 2 - 5000, side = Math.abs(-dx * Math.sin(0.2) + dy * Math.cos(0.2));
    if (Math.hypot(dx, dy) < 120 && side >= 29 && side <= 60) rode++;
  }
  assert.ok(rode, 'no pod came alongside');
  w.life.clear();
  assert.equal(w.life.things.length, 0);
});
