// The weather on a voyage: mostly clear, now and then a fog in which captains see far less (src/sim/weather.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { planWeather, fogAt, sightRange, windward, rolledFor, FOG_VIEW, ROLL, DEBUG_ROLL } from '../src/sim/weather.js';
import { VIEW, decodeSnapshot } from '../src/sim/protocol.js';
import { Host } from '../src/sim/host.js';
import { Voyage } from '../src/sim/voyage.js';
import { Ship, DT } from '../src/sim/ship.js';
import { landBetween } from '../src/sim/sight.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false, closings: false };
const TOKEN = 'ef'.repeat(16);

/** A seeded source of numbers, so the draws are the same every run. */
function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

test('a voyage is mostly clear: about one fog in 25 minutes, each three to five minutes long, well inside the voyage', () => {
  for (const [minutes, lo, hi] of [[15, 0, 1], [25, 0, 2], [35, 1, 2]]) {
    const length = minutes * 60;
    let fogs = 0, foggy = 0;
    const runs = 400, rand = seeded(minutes);
    for (let i = 0; i < runs; i++) {
      const ev = planWeather(length, 'subtropical', rand);
      assert.ok(ev.length >= lo && ev.length <= hi, `${minutes} min: ${ev.length} fogs`);
      for (const [k, e] of ev.entries()) {
        assert.equal(e.kind, 'fog');
        assert.ok(e.start >= 120 && e.end <= length - 60, 'not in the first two minutes or the last');
        assert.ok(e.end - e.start >= 179 && e.end - e.start <= 301, 'three to five minutes');
        if (k) assert.ok(e.start >= ev[k - 1].end + 180, 'three minutes clear between two');
        foggy += e.end - e.start;
      }
      fogs += ev.length;
    }
    const mean = fogs / runs;
    assert.ok(Math.abs(mean - minutes / 25) < 0.15, `${minutes} min: ${mean.toFixed(2)} fogs on average`);
    assert.ok(foggy / (runs * length) < 0.25, 'clear at least three quarters of the time');
  }
  // more fog up north, less in the Mediterranean
  const count = (climate) => { const r = seeded(7); let n = 0; for (let i = 0; i < 400; i++) n += planWeather(1500, climate, r).length; return n; };
  assert.ok(count('northern') > count('subtropical') && count('subtropical') > count('mediterranean'));
});

test('fog rolls in, lies thick and clears, and how far a captain sees goes with it', () => {
  const ev = [{ kind: 'fog', start: 100, end: 400 }];
  assert.equal(fogAt(ev, 50), 0);
  assert.equal(fogAt(ev, 100), 0);
  assert.ok(Math.abs(fogAt(ev, 100 + ROLL / 2) - 0.5) < 1e-9, 'halfway in');
  assert.equal(fogAt(ev, 250), 1);
  assert.ok(fogAt(ev, 400 - ROLL / 4) < 0.5 && fogAt(ev, 400 - ROLL / 4) > 0, 'clearing');
  assert.equal(fogAt(ev, 401), 0);
  assert.equal(sightRange(0), VIEW);
  assert.equal(sightRange(1), FOG_VIEW);
  // the wind blows toward its angle: a wind toward the east comes from the west
  assert.equal(windward(0), 'west');
  assert.equal(windward(Math.PI / 2), 'north');   // toward the south (y down), so from the north
});

test('the news warns a minute before the fog rolls in, and says when it lifts', () => {
  const w = new Voyage('strait', polys, { ...quiet, weather: [{ kind: 'fog', start: 90, end: 300 }] });
  const news = () => w.drain().filter((e) => e.t === 'news').map((e) => e.text);
  w.t = 20; w.updateWeather();
  assert.deepEqual(news(), []);
  w.t = 31; w.updateWeather();
  assert.match(news()[0], /fog bank is rolling in from the/);
  w.t = 200; w.updateWeather();
  assert.equal(w.fog, 1);
  assert.deepEqual(news(), []);
  w.t = 301; w.updateWeather();
  assert.deepEqual(news(), ['The fog has lifted']);
  assert.equal(w.fog, 0);
  assert.deepEqual(w.voyageInfo().weather, [{ kind: 'fog', start: 90, end: 300 }], 'the browser is told the weather when it joins');
});

test('the debug fog comes in within a few seconds, and clears as quickly from however thick it lies', () => {
  for (const y of [0, 0.1, 0.5, 0.9, 1]) {
    const x = rolledFor(y);
    assert.ok(Math.abs(fogAt([{ kind: 'fog', start: -10, end: x * 10, roll: 10 }], 0) - y) < 1e-9, `rolledFor(${y})`);
  }
  const w = new Voyage('strait', polys, { ...quiet, weather: [] });
  w.debug = true;
  const said = [];
  const say = (text) => said.push(text);
  w.t = 50; w.debugFog(null, say);
  assert.equal(said.pop(), 'A fog rolls in');
  w.t = 50 + DEBUG_ROLL; w.updateWeather();
  assert.equal(w.fog, 1, 'thick in a few seconds');
  assert.deepEqual(w.voyageInfo().weather[0].roll, DEBUG_ROLL, 'the browser is told it rolls in quickly');
  w.t = 90; w.debugFog(null, say);
  assert.equal(said.pop(), 'The fog is clearing');
  w.t = 90 + DEBUG_ROLL + 0.01; w.updateWeather();
  assert.equal(w.fog, 0, 'clear in a few seconds');
  // a natural fog half rolled in thins from as thick as it is, without a jump
  const v = new Voyage('strait', polys, { ...quiet, weather: [{ kind: 'fog', start: 100, end: 400 }] });
  v.debug = true;
  v.t = 100 + ROLL / 2;
  const before = fogAt(v.weather, v.t);
  v.debugFog(null, say);
  assert.ok(Math.abs(fogAt(v.weather, v.t) - before) < 1e-9, 'no jump');
  assert.equal(fogAt(v.weather, v.t + DEBUG_ROLL), 0);
});

test('in fog the server sends a captain only the ships close by', () => {
  const store = { load: () => null, save: () => {}, token: () => TOKEN };
  const w = new Voyage('strait', polys, { ...quiet, weather: [] });
  const host = new Host(w, store);
  const snaps = [];
  const se = host.open((d) => { if (typeof d !== 'string') snaps.push(d); });
  se.receive(JSON.stringify({ t: 'hello', token: TOKEN, name: 'Anne' }));
  const me = se.player.ship, c = w.chart;
  // open water, and two spots in plain sight of her: one near, one well past the fog's reach
  let spot = null;
  for (let y = 600; y < c.frame.h - 600 && !spot; y += 101) for (let x = 600; x < c.frame.w - 600 && !spot; x += 97) {
    const near = [x + 200, y], far = [x + 900, y];
    if ([[x, y], near, far].every(([a, b]) => c.dist(a, b) > 80) && landBetween(c, x, y, ...far) === 0) spot = { at: [x, y], near, far };
  }
  me.x = spot.at[0]; me.y = spot.at[1]; me.speed = 0;
  const put = (at) => { const s = new Ship('sloop', at[0], at[1], 0); s.ai = { role: 'trader', hove: true }; s.name = 'X'; w.ships.set(s.id, s); return s; };
  const near = put(spot.near), far = put(spot.far);
  w.index();
  const sent = () => { snaps.length = 0; for (let i = 0; i < 4; i++) host.advance(DT); return new Set(decodeSnapshot(snaps.at(-1)).ships.map((s) => s.id)); };
  let ids = sent();
  assert.ok(ids.has(near.id) && ids.has(far.id), 'clear: both in sight');
  w.weather.push({ kind: 'fog', start: w.t - 100, end: w.t + 1000 });
  ids = sent();
  assert.ok(ids.has(me.id) && ids.has(near.id), 'fog: her own ship and the near one');
  assert.ok(!ids.has(far.id), 'fog: not the far one');
});

// ---- the NPC captains and the forts see no farther in fog than the captains do

/** A Voyage with one captain aboard, her ship stopped in open water clear of the forts' guns. */
function seaWith(weather) {
  const w = new Voyage('strait', polys, { ...quiet, weather });
  const p = w.join({ name: 'Anne' });
  const me = p.ship, c = w.chart;
  outer: for (let y = 600; y < c.frame.h - 600; y += 101) for (let x = 600; x < c.frame.w - 600; x += 97) {
    if (c.dist(x, y) < 700 || w.places.some((q) => Math.hypot(q.fort.x - x, q.fort.y - y) < q.range + 900)) continue;
    me.x = x; me.y = y; break outer;
  }
  me.speed = 0; me.sail = 0;
  return { w, me };
}
const pirate = (w, x, y) => { const s = new Ship('sloop', x, y, 0); s.faction = 'pirate'; s.ai = { role: 'raider' }; w.ships.set(s.id, s); w.index(); return s; };
const thick = [{ kind: 'fog', start: -100, end: 10000 }];

test('a pirate on the lookout spots a captain 500 px off on a clear day, but not in fog till she is close', async () => {
  const { think } = await import('../src/sim/ai.js');
  for (const [weather, d, sees] of [[[], 500, true], [thick, 500, false], [thick, 200, true]]) {
    const { w, me } = seaWith(weather);
    w.updateWeather();
    const r = pirate(w, me.x + d, me.y);
    r.ai.look = 0;
    think(r, w, w.env);
    assert.equal(r.ai.target === me.id, sees, `${weather.length ? 'fog' : 'clear'}, ${d} px`);
  }
});

test('a pirate who loses her quarry in the fog makes for where she saw her last, then gives up', async () => {
  const { think, SEARCH_TIME } = await import('../src/sim/ai.js');
  const { w, me } = seaWith(thick);
  w.updateWeather();
  const r = pirate(w, me.x + 200, me.y);
  r.ai.look = 0;
  think(r, w, w.env);
  assert.equal(r.ai.target, me.id);
  me.x -= 600;                                  // she slips away into the fog
  const lastX = me.x + 600;
  think(r, w, w.env);
  assert.equal(r.ai.target, null, 'lost her');
  assert.ok(r.ai.search && Math.abs(r.ai.search.x - (lastX)) < 1e-6 && r.ai.search.y === me.y, 'makes for where she was last seen');
  w.t += SEARCH_TIME + 1;
  think(r, w, w.env);
  assert.equal(r.ai.search, null, 'and gives up after a while');
});

test('a fort fires only at what its gunners can see: not into the fog', () => {
  for (const [weather, fires] of [[[], true], [thick, false]]) {
    const w = new Voyage('strait', polys, { ...quiet, weather });
    const p = w.join({ name: 'Anne' }), me = p.ship;
    me.provoked = true;        // the garrison's forts let a beginner boat alone until she provokes them (tests/garrison.test.js)
    w.updateWeather();
    // a fort with guns, and a spot in its reach but past what can be seen in fog
    const q = w.places.find((o) => o.guns > 0 && o.range > 360);
    let spot = null;
    for (let a = 0; a < 6.28 && !spot; a += 0.1) {
      const x = q.fort.x + Math.cos(a) * 340, y = q.fort.y + Math.sin(a) * 340;
      if (w.chart.dist(x, y) > 20) spot = [x, y];
    }
    me.x = spot[0]; me.y = spot[1]; me.speed = 0;
    for (const o of w.places) o.fortClock = o === q ? 0 : 99;
    w.index();
    const before = w.balls.length + w.pending.length;
    w.updateForts(0.01);
    assert.equal(w.balls.length + w.pending.length > before, fires, weather.length ? 'fog' : 'clear');
  }
});

test('a warship done running from a foe hidden in the fog goes back to her beat (no crash when the grudge is let go)', async () => {
  const { think } = await import('../src/sim/ai.js');
  const { w, me } = seaWith(thick);
  w.updateWeather();
  w.t = 1000;
  const n = new Ship('brig', me.x + 800, me.y, 0);
  n.faction = 'crown'; n.ai = { role: 'navy', patrol: { x: n.x, y: n.y }, broke: { t: w.t - 121, from: me.id } };
  n.aggro = { by: me.id, t: w.t - 10 };          // she was fired on a little while ago, by a ship now lost in the fog
  w.ships.set(n.id, n); w.index();
  assert.doesNotThrow(() => think(n, w, w.env));
  assert.equal(n.ai.broke, null, 'done running');
  assert.equal(n.aggro, null, 'and the grudge let go');
});
