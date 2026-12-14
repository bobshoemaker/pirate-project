// Home, the shipyard (src/client/yard.js and yardart.js): its coast and cleared ground, the places to click, and the
// berth built to a hull.
import test from 'node:test';
import assert from 'node:assert/strict';
import { YARD, BOX, SLIP, PLACES, PROPS, STREET, shoreAt, coastDist, chartBytes, cleared, markField } from '../src/client/yard.js';
import { PIECES, berth, draftOf, KEEL_BLOCKS, RES } from '../src/client/yardart.js';
import { TRADERS } from '../src/sim/traders.js';
import manifest from '../assets/manifest.js';

test('yard: the shore point is on the shore, the yard ashore and the bay at sea', () => {
  assert.ok(Math.abs(coastDist(YARD.x, YARD.y + shoreAt(0))) < 0.01);
  assert.ok(coastDist(YARD.x, YARD.y - 60) < -40, 'the yard is well ashore');
  assert.ok(coastDist(YARD.x, YARD.y + 120) > 80, 'open water off the slip');
  // a bay: the headlands either side reach farther out than the beach between them
  assert.ok(shoreAt(-330) > shoreAt(0) + 100 && shoreAt(330) > shoreAt(0) + 100);
});

test('yard: the chart is land at the back, sea at the front, and its bytes agree with the mark at the shore point', () => {
  const b = chartBytes(), { gw, gh, cell } = YARD;
  assert.equal(b.length, gw * gh);
  const at = (x, y) => b[Math.round(y / cell) * gw + Math.round(x / cell)];
  assert.ok(at(YARD.x, YARD.y - 400) < 128, 'inland');
  assert.ok(at(YARD.x, YARD.y + 400) > 128, 'out to sea');
  const f = markField(), [x0, y0, w, h] = BOX;
  assert.equal(f.length, w * h * 2);
  const coast = (lx, ly) => f[((ly - y0) * w + (lx - x0)) * 2], clear = (lx, ly) => f[((ly - y0) * w + (lx - x0)) * 2 + 1];
  assert.ok(coast(0, -40) < 128 && coast(0, 60) > 128);
  assert.equal(clear(0, -60), 255, 'the middle of the yard is level and bare');
  assert.equal(clear(-190, -170), 0, 'the corner of the box is left to the country');
});

test('yard: every trader has a place, each place a piece, and all of them stand ashore on cleared ground', () => {
  const traders = PLACES.filter((p) => p.kind === 'trader').map((p) => p.id).sort();
  assert.deepEqual(traders, Object.keys(TRADERS).sort());
  assert.equal(PLACES.filter((p) => p.kind === 'ship').length, 1);
  assert.equal(PLACES.filter((p) => p.kind === 'store').length, 1);
  assert.equal(PLACES.filter((p) => p.kind === 'voyage').length, 1);
  assert.equal(new Set(PLACES.map((p) => p.id)).size, PLACES.length);
  for (const p of PLACES) {
    if (p.kind === 'ship') continue;
    assert.ok(PIECES[p.piece], `${p.id} has a piece`);
    if (p.kind === 'voyage') continue;                     // the jetty stands in the water
    assert.ok(coastDist(YARD.x + p.x, YARD.y + p.y) < -12, `${p.id} is ashore`);
    assert.ok(cleared(p.x, p.y) > 0.9, `${p.id} stands on cleared ground`);
    assert.ok(Math.hypot(p.x - SLIP.x, p.y - (SLIP.stern - 35)) > 30, `${p.id} is clear of the slip`);
  }
  for (const [name] of PROPS) assert.ok(PIECES[name], `${name} is a piece`);
  assert.ok(cleared(STREET.x, STREET.y) === 1);
});

test('yard: no building stands where the longest ship lies on the slip', () => {
  const longest = Math.max(...Object.values(manifest).filter((m) => m.hull).map((m) => m.hull.length));
  const beam = Math.max(...Object.values(manifest).filter((m) => m.hull).map((m) => m.hull.beam));
  for (const p of [...PLACES.filter((q) => q.piece && q.kind !== 'voyage'), ...PROPS.map(([piece, x, y, heading]) => ({ id: piece, piece, x, y, heading }))]) {
    // the piece's box as it is turned: its own x lies across its heading, its y along it
    const { vox } = PIECES[p.piece](), h = p.heading ?? Math.PI / 2, c = Math.abs(Math.cos(h)), s = Math.abs(Math.sin(h));
    const halfX = (s * vox.W + c * vox.L) / 2 / RES, halfY = (c * vox.W + s * vox.L) / 2 / RES;
    const inY = p.y + halfY > SLIP.stern - longest - 12 && p.y - halfY < SLIP.stern;
    const inX = Math.abs(p.x - SLIP.x) - halfX < beam + 8;
    assert.ok(!(inX && inY), `${p.id} keeps off the slip`);
  }
});

test('yard: every piece is a block of voxels with something in it, standing on the ground', () => {
  for (const [name, make] of Object.entries(PIECES)) {
    const { vox, pick } = make();
    assert.equal(vox.a.length, vox.W * vox.L * vox.H * 4, name);
    let n = 0, ground = 0;
    for (let z = 0; z < vox.H; z++) for (let y = 0; y < vox.L; y++) for (let x = 0; x < vox.W; x++) if (vox.has(x, y, z)) { n++; if (z === 0) ground++; }
    assert.ok(n > 200, `${name} has ${n} voxels`);
    assert.ok(ground > 0, `${name} touches the ground`);
    assert.ok(pick >= 0);
  }
  for (const p of PLACES) if (p.piece && p.kind !== 'voyage') assert.ok(PIECES[p.piece]().pick >= 10, `${p.id} can be clicked`);
});

test('yard: the berth is built to the hull: deeper for a broader one, her bottom under her waterline and nothing above it in her way', () => {
  const hullMask = (w, l, half) => {
    const m = new Uint8Array(w * l);
    for (let y = 4; y < l - 4; y++) {
      const t = (y - 4) / (l - 9), b = half * Math.sin(Math.PI * Math.min(1, t * 1.3 + 0.12)) ** 0.6;
      for (let x = 0; x < w; x++) if (Math.abs(x - (w - 1) / 2) <= b) m[y * w + x] = 1;
    }
    return m;
  };
  const small = berth(hullMask(74, 136, 14), 74, 136), big = berth(hullMask(78, 204, 21), 78, 204);
  assert.ok(small && big);
  assert.ok(big.draft > small.draft && big.lift > small.lift);
  assert.equal(small.lift, (KEEL_BLOCKS + draftOf(small.wide)) / RES);
  assert.equal(berth(new Uint8Array(20 * 20), 20, 20), null, 'no hull, no berth');
  for (const b of [small, big]) {
    const V = b.vox, top = KEEL_BLOCKS + b.draft, has = (x, y, z) => V.has(x, y, z);
    assert.equal(V.W, b.w); assert.equal(V.L, b.l); assert.equal(V.H, b.h);
    // amidships: the keel blocks under her, her bottom up to the waterline, and clear air where her own stack goes
    const ym = Math.round((b.y0 + b.y1) / 2), r = b.rows[ym], xm = b.pad + Math.round((r[0] + r[1]) / 2);
    assert.ok(has(xm, b.pad + ym, top - 1), 'her bottom reaches her waterline');
    assert.ok(has(xm, b.pad + ym, KEEL_BLOCKS), 'her keel sits on the blocks');
    for (let z = top; z < V.H; z++) assert.ok(!has(xm, b.pad + ym, z), 'nothing of the berth where she is drawn');
    // her bottom narrows toward the keel
    const span = (z) => { let n = 0; for (let x = 0; x < V.W; x++) if (has(x, b.pad + ym, z) && x >= b.pad + r[0] && x <= b.pad + r[1]) n++; return n; };
    assert.ok(span(top - 1) > span(KEEL_BLOCKS + 1));
    // the ways run on astern of her, down toward the water (her nose is at +y, so astern is toward y = 0)
    let astern = 0;
    for (let y = 0; y < b.pad + b.y0 - 4; y++) for (let x = 0; x < V.W; x++) if (has(x, y, 0)) astern++;
    assert.ok(astern > 40, 'ways astern of her');
  }
});
