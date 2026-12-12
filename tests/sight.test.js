// Land stands in the way: a captain sees ships and cargo only where no body of land lies between (src/sim/sight.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Host } from '../src/sim/host.js';
import { Voyage } from '../src/sim/voyage.js';
import { Ship, DT } from '../src/sim/ship.js';
import { decodeSnapshot } from '../src/sim/protocol.js';
import { sees, landBetween, sightRays, BLOCK } from '../src/sim/sight.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 }, treasureAt: false, closings: false };
const TOKEN = 'cd'.repeat(16);

/** Two points at sea with a stretch of land between them, and a third in open water within sight of the first. */
function spots(chart) {
  const { w, h } = chart.frame;
  for (let y = 400; y < h - 400; y += 97) for (let x = 400; x < w - 400; x += 89) {
    if (chart.dist(x, y) < 80) continue;
    for (let a = 0; a < 6.28; a += 0.4) {
      const bx = x + Math.cos(a) * 900, by = y + Math.sin(a) * 900;
      if (chart.dist(bx, by) < 80 || landBetween(chart, x, y, bx, by) < 300) continue;
      for (let c = 0; c < 6.28; c += 0.3) {
        const cx = x + Math.cos(c) * 600, cy = y + Math.sin(c) * 600;
        if (chart.dist(cx, cy) > 80 && landBetween(chart, x, y, cx, cy) === 0) return { a: [x, y], hidden: [bx, by], open: [cx, cy] };
      }
    }
  }
  throw new Error('no spots');
}

test('a body of land hides what is behind it; a little land does not, and once seen she stays seen a little longer', () => {
  const w = new Voyage('strait', polys, quiet), c = w.chart;
  const { a, hidden, open } = spots(c);
  assert.equal(sees(c, ...a, ...open), true);
  assert.equal(sees(c, ...a, ...hidden), false);
  // a line over only a little land still sees
  const fake = { dist: (x) => (x > 100 && x < 100 + BLOCK - 10 ? -5 : 50) };
  assert.equal(sees(fake, 0, 0, 400, 0), true);
  const more = { dist: (x) => (x > 100 && x < 100 + BLOCK + 12 ? -5 : 50) };
  assert.equal(sees(more, 0, 0, 400, 0), false, 'past the limit, hidden');
  assert.equal(sees(more, 0, 0, 400, 0, true), true, 'but one already in sight is kept till a little more land');
  // the rays stop where the land does
  const r = sightRays(c, ...a, 1300, 64);
  assert.ok(Math.min(...r) < 1300 && r.every((d) => d > 0));
});

test('the server sends a captain only the ships she can see', () => {
  const store = { load: () => null, save: () => {}, token: () => TOKEN };
  const w = new Voyage('strait', polys, quiet);
  const host = new Host(w, store);
  const snaps = [];
  const se = host.open((d) => { if (typeof d !== 'string') snaps.push(d); });
  se.receive(JSON.stringify({ t: 'hello', token: TOKEN, name: 'Anne' }));
  const p = se.player, me = p.ship;
  const { a, hidden, open } = spots(w.chart);
  me.x = a[0]; me.y = a[1]; me.speed = 0;
  const put = (at) => { const s = new Ship('sloop', at[0], at[1], 0); s.ai = { role: 'trader', hove: true }; s.name = 'X'; w.ships.set(s.id, s); return s; };
  const behind = put(hidden), inView = put(open);
  w.index();
  snaps.length = 0;
  host.advance(DT); host.advance(DT); host.advance(DT); host.advance(DT);
  const last = decodeSnapshot(snaps.at(-1));
  const ids = new Set(last.ships.map((s) => s.id));
  assert.ok(ids.has(me.id), 'her own ship');
  assert.ok(ids.has(inView.id), 'the ship in open water');
  assert.ok(!ids.has(behind.id), 'not the one behind the land');
});
