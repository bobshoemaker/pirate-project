// A voyage's towns and villages in peace, and its wrecks and castaways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { MAPS, mapFrame, CLIMATES } from '../src/sim/maps.js';
import { layout } from '../src/sim/voyage.js';
import { Chart } from '../src/sim/chart.js';
import { salePrice, MARKETS } from '../src/sim/settlements.js';
import { WRECK_SPEED } from '../src/sim/salvage.js';
import { DT } from '../src/sim/ship.js';
import { drawnCoast } from '../src/client/coast.js';
import { placeHamlets } from '../src/client/poi.js';
import polys from '../assets/maps/strait.js';

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
function off(w, p, q) { const s = p.ship; s.x = q.x; s.y = q.y; s.speed = 0; s.sail = 0; s.set = [0, 0]; }
const said = (w, p) => w.drain().filter((e) => e.to === p.id && e.text).map((e) => e.text);

test('shore: every map has towns and more villages, and lays out', async () => {
  for (const m of Object.values(MAPS)) {
    assert.ok(m.sites.some((q) => q.kind === 'town'), `${m.id} has a town`);
    assert.ok(m.sites.filter((q) => q.kind === 'village').length >= 3, `${m.id} has villages`);
    const chart = new Chart((await import(`../assets/maps/${m.id}.js`)).default, mapFrame(m));
    const lay = layout(m, chart);
    assert.equal(lay.places.length, m.sites.length);
    // and hamlets inland, on land well back from the shore, room left in the land shader for them
    const rings = lay.places.map((q) => [q.fort.x, q.fort.y, q.radius]);
    const hs = placeHamlets(m, chart, drawnCoast(chart, rings, 1), CLIMATES[m.climate].cliffs, lay.places, Math.min(22, 48 - rings.length));
    assert.ok(hs.length >= 6, `${m.id}: ${hs.length} hamlets`);
    assert.ok(rings.length + hs.length <= 48);
    for (const h of hs) assert.ok(chart.dist(h.x, h.y) < -60, `${m.id} ${h.id} inland`);
  }
});

test('shore: trade, hire, patch and explore at a town; a raid ends it', () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const p = w.join({ name: 'T', gold: 500 });
  const q = w.places.find((o) => o.kind === 'town');
  off(w, p, q);
  p.profile.inventory.cargo = { pearls: 2 };
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'sell', item: 'pearls', n: 2 });
  assert.equal(p.profile.gold, 500 + 2 * salePrice('town', 'pearls'));
  assert.ok(!p.profile.inventory.cargo.pearls);
  p.ship.crew = p.ship.crewMax - 2;
  const before = q.people, gold = p.profile.gold;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'hire', n: 5 });
  assert.equal(p.ship.crew, p.ship.crewMax);
  assert.equal(q.people, before - 2);
  assert.equal(p.profile.gold, gold - 2 * MARKETS.town.hire);
  p.ship.hull = 50;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'patch' });
  assert.equal(p.ship.hull, 60);
  // a party ashore to look about, once
  w.command(p.id, { t: 'cmd', c: 'explore', site: q.id });
  assert.equal(p.voyage.task.kind, 'explore');
  assert.equal(q.visitor, p.ship.id);
  for (let i = 0; i < (MARKETS.town.explore + 1) / DT; i++) { off(w, p, q); w.tick(); }
  assert.equal(p.voyage.task, null);
  assert.equal(q.visitor, 0);
  assert.ok(w.me(p).voyage.explored.includes(q.id));
  w.drain();
  w.command(p.id, { t: 'cmd', c: 'explore', site: q.id });
  assert.match(said(w, p).join(), /seen all there is/);
  // raid it, and it won't deal again
  w.command(p.id, { t: 'cmd', c: 'land' });
  assert.ok(w.me(p).voyage.unwelcome.includes(q.id));
  w.drain();
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'patch' });
  assert.ok(said(w, p).some((t) => /won.t deal|fighting off/.test(t)));
});

test('shore: salvage a wreck, pick up castaways', () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const p = w.join({ name: 'T', gold: 0 });
  assert.ok(w.wrecks.size >= 2 && w.castaways.size >= 1);
  const wr = [...w.wrecks.values()][0], s = p.ship;
  p.profile.inventory.cargo = {};
  s.cargo = 0;
  s.x = wr.x + 60; s.y = wr.y; s.speed = 0; s.sail = 0; s.set = [0, 0];
  w.command(p.id, { t: 'cmd', c: 'salvage', id: wr.id });
  assert.equal(p.voyage.task.kind, 'salvage');
  for (let i = 0; i < 15 / DT; i++) { s.x = wr.x + 60; s.y = wr.y; s.speed = 0; w.tick(); }
  assert.equal(p.voyage.task, null);
  assert.ok(s.cargo > 0 || Object.keys(p.profile.inventory.cargo).length, 'something came aboard');
  // too fast: the boats can't go
  s.speed = WRECK_SPEED + 10;
  w.drain();
  w.command(p.id, { t: 'cmd', c: 'salvage', id: [...w.wrecks.values()].find((o) => !o.emptied)?.id ?? wr.id });
  assert.equal(p.voyage.task, null);
  // castaways: sail up slowly and they sign on
  const c = [...w.castaways.values()][0];
  s.crew = 4;
  s.x = c.x + 20; s.y = c.y; s.speed = 5;
  w.tick();
  assert.ok(s.crew > 4);
  assert.ok(!w.castaways.has(c.id));
});

test('shore: every find an exploring party can bring back is a real item', async () => {
  const { exploreFind } = await import('../src/sim/settlements.js');
  const { ITEMS } = await import('../src/sim/inventory.js');
  const ship = { crew: 5, crewMax: 10, wounded: 1 };
  for (const kind of ['village', 'town']) {
    const q = { kind, name: 'Here' };
    for (let r = 0; r < 1; r += 0.01) for (let i = 0; i < 6; i++) {
      const f = exploreFind(q, ship, r, (a) => a[i % a.length]);
      assert.ok(f.text);
      for (const id of Object.keys(f.items || {})) assert.ok(ITEMS[id], `${kind}: ${id}`);
    }
  }
});
