// A voyage's towns and villages in peace, and its wrecks and castaways.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { MAPS, mapFrame, CLIMATES, SITE_KINDS } from '../src/sim/maps.js';
const SITE_KINDS_SETTLED = (q) => !!SITE_KINDS[q.kind]?.settled;
import { layout } from '../src/sim/voyage.js';
import { Chart } from '../src/sim/chart.js';
import { salePrice, buyPrice, MARKETS, GLUT, GLUT_FLOOR, PATCH_SECS, TRIBE, tribeFind } from '../src/sim/settlements.js';
import { coinAboard, ITEMS } from '../src/sim/inventory.js';
import { WRECK_SPEED } from '../src/sim/salvage.js';
import { DT } from '../src/sim/ship.js';
import { VIEW } from '../src/sim/protocol.js';
import { drawnCoast } from '../src/client/coast.js';
import { placeHamlets } from '../src/client/poi.js';
import polys from '../assets/maps/strait.js';
import cyclades from '../assets/maps/cyclades.js';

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

/** No ships at sea but the captains' (a voyage keeps its map's traffic whatever opts.npcs says). */
function calm(w) {
  for (const k of Object.keys(w.npcCounts)) w.npcCounts[k] = 0;
  for (const s of [...w.ships.values()]) if (s.ai) w.ships.delete(s.id);
  w.lonely = () => {};
  return w;
}

test('shore: trade, hire, patch and explore at a town; a raid ends it', () => {
  const w = calm(new Voyage('strait', polys, { ...quiet, debug: true }));
  const p = w.join({ name: 'T', gold: 500 });
  const q = w.places.find((o) => o.kind === 'town');
  off(w, p, q);
  p.profile.inventory.cargo = { pearls: 2 };
  const first = salePrice(q, 'pearls'), box = q.loot;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'sell', item: 'pearls', n: 2 });
  // paid in coin into the hold, out of the town's strongbox, and the second for a little less than the first
  const paid = coinAboard(p.profile.inventory);
  assert.equal(p.profile.gold, 500, 'nothing into the purse');
  assert.equal(paid, first + Math.floor(ITEMS.pearls.price * (q.wants.includes('pearls') ? MARKETS.town.want : MARKETS.town.goods) * (1 - GLUT)));
  assert.equal(q.loot, box - paid);
  assert.ok(!p.profile.inventory.cargo.pearls);
  p.ship.crew = p.ship.crewMax - 2;
  const before = q.people;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'hire', n: 2 });
  assert.equal(p.ship.crew, p.ship.crewMax);
  assert.equal(q.people, before - 2);
  // paid with the coin aboard first
  assert.equal(coinAboard(p.profile.inventory), Math.max(0, paid - 2 * MARKETS.town.hire));
  assert.equal(p.profile.gold, 500 - Math.max(0, 2 * MARKETS.town.hire - paid));
  // the yard patches her slowly, a point at a time paid for as it is done, while she lies here
  p.ship.hull = 80;
  const purse0 = coinAboard(p.profile.inventory) + p.profile.gold;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'patch' });
  assert.equal(p.voyage.task.kind, 'patch');
  for (let i = 0; i < 3 / DT; i++) { off(w, p, q); w.tick(); }
  assert.ok(p.ship.hull > 80 && p.ship.hull < MARKETS.town.patchTo, 'part way');
  for (let i = 0; i < (10 * PATCH_SECS + 1) / DT; i++) { off(w, p, q); w.tick(); }
  assert.equal(p.ship.hull, MARKETS.town.patchTo);
  assert.equal(p.voyage.task, null);
  assert.equal(coinAboard(p.profile.inventory) + p.profile.gold, purse0 - 10 * MARKETS.town.patch);
  // and stops when she gets under way
  p.ship.hull = 60;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'patch' });
  for (let i = 0; i < 3 / DT; i++) { off(w, p, q); w.tick(); }
  p.ship.speed = 60; w.tick();
  assert.equal(p.voyage.task, null);
  const stopped = p.ship.hull;
  assert.ok(stopped > 60 && stopped < 66);
  p.ship.hull = 100; off(w, p, q);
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
  // raid it, and it won't deal again: nor will any other village or town on the coast
  w.command(p.id, { t: 'cmd', c: 'land' });
  assert.ok(w.me(p).voyage.unwelcome.includes(q.id));
  assert.equal(w.me(p).voyage.raided, q.name);
  w.drain();
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'patch' });
  assert.ok(said(w, p).some((t) => /won.t deal|fighting off/.test(t)));
  const other = w.places.find((o) => o.kind === 'village');
  off(w, p, other);
  w.drain();
  w.command(p.id, { t: 'cmd', c: 'deal', site: other.id, act: 'patch' });
  assert.ok(said(w, p).some((t) => /Word of what you did at/.test(t)));
  // another captain is welcome there still, though a village has no yard and no men to hire
  const o = w.join({ name: 'U', gold: 500 });
  off(w, o, other);
  o.ship.hull = 40; o.ship.crew = o.ship.crewMax - 2;
  w.drain();
  w.command(o.id, { t: 'cmd', c: 'deal', site: other.id, act: 'patch' });
  w.command(o.id, { t: 'cmd', c: 'deal', site: other.id, act: 'hire', n: 1 });
  assert.equal(o.ship.hull, 40);
  assert.equal(o.ship.crew, o.ship.crewMax - 2);
  const told = said(w, o).join(' | ');
  assert.match(told, /no carpenters/);
  assert.match(told, /hands to hire in a town/);
  o.profile.inventory.cargo = { pearls: 1 };
  w.command(o.id, { t: 'cmd', c: 'deal', site: other.id, act: 'sell', item: 'pearls', n: 1 });
  assert.ok(coinAboard(o.profile.inventory) > 0, 'but it trades');
});

test('shore: what a place wants it pays well for, less as it is sold more, and only while its strongbox lasts', () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const q = w.places.find((o) => o.kind === 'town'), v = w.places.find((o) => o.kind === 'village');
  assert.equal(q.wants.length, MARKETS.town.wants);
  assert.equal(v.wants.length, MARKETS.village.wants);
  for (const id of [...q.wants, ...v.wants]) assert.ok(ITEMS[id]?.kind === 'loot', id);
  const want = q.wants[0], other = ['fruit', 'sugar', 'iron', 'silk'].find((id) => !q.wants.includes(id));
  assert.ok(salePrice(q, want) / ITEMS[want].price > salePrice(q, other) / ITEMS[other].price);
  assert.ok(salePrice(q, 'repair') / ITEMS.repair.price < salePrice(q, other) / ITEMS[other].price, 'stores for less than goods');
  assert.equal(salePrice(q, 'coin'), 0);
  const full = salePrice(q, want);
  q.sold[want] = 3;
  assert.equal(salePrice(q, want), Math.floor(ITEMS[want].price * MARKETS.town.want * (1 - 3 * GLUT)));
  q.sold[want] = 100;
  assert.equal(salePrice(q, want), Math.floor(ITEMS[want].price * MARKETS.town.want * GLUT_FLOOR));
  assert.ok(salePrice(q, want) < full);
  // an empty strongbox buys nothing
  const p = w.join({ name: 'T', gold: 0 });
  off(w, p, v);
  p.profile.inventory.cargo = { silk: 1 };
  v.loot = 5;
  w.drain();
  w.command(p.id, { t: 'cmd', c: 'deal', site: v.id, act: 'sell', item: 'silk', n: 1 });
  assert.equal(p.profile.inventory.cargo.silk, 1);
  assert.ok(said(w, p).some((t) => /no more coin/.test(t)));
});

test('shore: selling to a place and then raiding it brings home no more coin than the raid alone', () => {
  const run = (sellFirst) => {
    const w = new Voyage('strait', polys, { ...quiet, debug: true });
    const p = w.join({ name: 'T', gold: 0 });
    const q = w.places.find((o) => o.kind === 'village');
    off(w, p, q);
    p.profile.inventory.cargo = { pearls: 2 };
    if (sellFirst) w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'sell', item: 'pearls', n: 2 });
    const goods = q.loot + coinAboard(p.profile.inventory);
    return { total: goods, pearls: p.profile.inventory.cargo.pearls || 0 };
  };
  const raidOnly = run(false), both = run(true);
  assert.equal(both.total, raidOnly.total, 'the coin is the strongbox, either way');
  assert.equal(both.pearls, 0);
  assert.equal(raidOnly.pearls, 2);
});

test('shore: what an exploring party is given comes out of the place: its coin, its men', async () => {
  const { exploreFind } = await import('../src/sim/settlements.js');
  const q = { kind: 'town', name: 'X', loot: 20, people: 1 }, s = { crew: 10, crewMax: 20, wounded: 0 };
  const men = exploreFind(q, s, 0.6, (a) => a[0]);
  assert.equal(men.men, 1, 'no more men than the place has');
  const gold = exploreFind(q, { ...s, crew: 20 }, 0.9, (a) => a[0]);
  assert.equal(gold.gold, 20, 'no more coin than its strongbox holds');
  assert.ok(!exploreFind({ ...q, loot: 0 }, { ...s, crew: 20 }, 0.9).gold);
});

test('shore: a place sells what it makes cheaply and stores for a ship dearly, from a stock that runs out', () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const q = w.places.find((o) => o.kind === 'town');
  const p = w.join({ name: 'T', gold: 1000 });
  off(w, p, q);
  p.profile.inventory.cargo = {};
  const own = Object.keys(q.stock).find((id) => ITEMS[id].kind === 'loot');
  assert.ok(own, 'a town sells what it makes');
  assert.ok(buyPrice(q, own) < ITEMS[own].price);
  assert.ok(buyPrice(q, 'repair') > ITEMS.repair.price);
  const n = q.stock.repair, box = q.loot;
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'buy', item: 'repair', n: 1 });
  assert.equal(p.profile.inventory.cargo.repair, 1);
  assert.equal(p.profile.gold, 1000 - buyPrice(q, 'repair'));
  assert.equal(q.stock.repair, n - 1);
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'buy', item: 'repair', n: 50 });
  assert.equal(q.stock.repair, undefined, 'sold out');
  assert.equal(p.profile.inventory.cargo.repair, n);
  // what is paid goes to the merchants, not the strongbox
  assert.equal(q.loot, box);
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

test('shore: a tribe’s camp can only be explored, and it is a gamble', () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const traffic = [...w.ships.values()];
  const q = w.places.find((o) => o.kind === 'tribe');
  assert.ok(q, 'the strait has a tribe');
  // apart from the other places, and no fishing boats or coasters from it
  for (const o of w.places) if (o !== q) assert.ok(Math.hypot(o.fort.x - q.fort.x, o.fort.y - q.fort.y) > q.radius + o.radius + 60, `${q.name} clear of ${o.name}`);
  for (const s of traffic) assert.ok(s.ai?.home !== q.id && s.ai?.dest !== q.id);
  calm(w);
  const p = w.join({ name: 'T', gold: 500 });
  off(w, p, q);
  w.drain();
  p.profile.inventory.cargo = { pearls: 1 };
  w.command(p.id, { t: 'cmd', c: 'deal', site: q.id, act: 'sell', item: 'pearls', n: 1 });
  w.command(p.id, { t: 'cmd', c: 'land' });
  const told = said(w, p).join(' | ');
  assert.match(told, /nothing to trade/);
  assert.match(told, /nothing worth taking/);
  assert.equal(p.voyage.landing, null);
  assert.equal(p.profile.inventory.cargo.pearls, 1);
  // a party ashore: driven off, with men lost
  const crew = p.ship.crew, rnd = Math.random;
  w.command(p.id, { t: 'cmd', c: 'explore', site: q.id });
  assert.equal(p.voyage.task?.kind, 'explore');
  assert.equal(p.voyage.task.need, TRIBE.explore);
  try {
    Math.random = () => 0.01;
    for (let i = 0; i < (TRIBE.explore + 1) / DT; i++) { off(w, p, q); w.tick(); }
  } finally { Math.random = rnd; }
  assert.equal(p.voyage.task, null);
  assert.ok(crew - p.ship.crew >= TRIBE.lost[0] && crew - p.ship.crew <= TRIBE.lost[1], `men lost: ${crew - p.ship.crew}`);
  assert.ok(said(w, p).some((t) => /drive it back to the boats/.test(t)));
  w.command(p.id, { t: 'cmd', c: 'explore', site: q.id });
  assert.match(said(w, p).join(), /seen all there is/);
  // another captain is made welcome, and comes back with gifts
  const o = w.join({ name: 'U' });
  off(w, o, q);
  o.profile.inventory.cargo = {};
  w.command(o.id, { t: 'cmd', c: 'explore', site: q.id });
  try {
    Math.random = () => 0.6;
    for (let i = 0; i < (TRIBE.explore + 1) / DT; i++) { off(w, o, q); w.tick(); }
  } finally { Math.random = rnd; }
  const got = Object.entries(o.profile.inventory.cargo).filter(([, n]) => n > 0);
  assert.ok(got.length && got.every(([id]) => TRIBE.gifts.includes(id)), JSON.stringify(got));
  // the odds: worse once word of a raid is about
  const s = { crew: 40, crewMax: 50, wounded: 0 };
  const attacks = (raided) => { let n = 0; for (let i = 0; i < 1000; i++) if (tribeFind(q, s, i / 1000, raided).attack) n++; return n; };
  assert.equal(attacks(false), TRIBE.attack * 1000);
  assert.equal(attacks(true), TRIBE.attackRaided * 1000);
  const outcomes = new Set();
  for (let i = 0; i < 1000; i++) { const f = tribeFind(q, { ...s, wounded: 3 }, i / 1000); outcomes.add(f.attack ? 'attack' : f.items ? 'gift' : f.heal ? 'heal' : f.rumour ? 'rumour' : 'empty'); }
  assert.deepEqual([...outcomes].sort(), ['attack', 'empty', 'gift', 'heal', 'rumour']);
});

test('shore: tribes’ camps are discoveries: settled at random each voyage, on the chart once sighted', async () => {
  const m = MAPS.find((o) => o.id === 'strait'), T = m.tribes;
  const chart = new Chart(polys, mapFrame(m));
  const a = layout(m, chart), b = layout(m, chart);
  assert.ok(a.camps.length > T.settled, `more spots (${a.camps.length}) than camps, so where they are is not known beforehand`);
  assert.deepEqual(a.camps.map((q) => [q.x, q.y]), b.camps.map((q) => [q.x, q.y]), 'the spots are the same every time');
  for (const q of a.camps) {
    assert.ok(chart.dist(q.fort.x, q.fort.y) < -q.radius * 0.85, 'room ashore for the huts');
    for (const o of [...a.places, ...a.edges]) assert.ok(Math.hypot(o.x - q.x, o.y - q.y) > 700, `clear of ${o.name}`);
  }
  const settled = new Set();
  for (let k = 0; k < 6; k++) {
    const w = new Voyage('strait', polys, { ...quiet, debug: true });
    const camps = w.places.filter((q) => q.kind === 'tribe');
    assert.equal(camps.length, T.settled);
    assert.equal(new Set(camps.map((q) => q.name)).size, camps.length, 'each a different tribe');
    for (const q of camps) { assert.ok(T.names.includes(q.name)); assert.ok(a.camps.some((o) => o.id === q.id && o.x === q.x)); }
    settled.add(camps.map((q) => q.id).sort().join());
    // not on her chart till she sights it
    const p = w.join({ name: 'T' });
    w.tick();
    assert.deepEqual(w.me(p).voyage.found, []);
    const q = camps[0];
    off(w, p, q);
    w.drain();
    for (let i = 0; i < 1.5 / DT; i++) { off(w, p, q); w.tick(); }
    assert.deepEqual(w.me(p).voyage.found, [q.id]);
    assert.ok(said(w, p).some((t) => t.includes(`the ${q.name}`)));
  }
  assert.ok(settled.size > 1, 'which spots are settled changes from voyage to voyage');
});

test('shore: every map has camps to find, of tribes or of others who live along its coast', async () => {
  for (const m of MAPS) {
    const T = m.tribes;
    assert.ok(T, `${m.id} has camps`);
    assert.ok(T.names.length >= T.settled && new Set(T.names).size === T.names.length, `${m.id}: enough different names`);
    for (const id of T.gifts || TRIBE.gifts) assert.ok(ITEMS[id], `${m.id}: ${id} is an item`);
    const chart = new Chart((await import(`../assets/maps/${m.id}.js`)).default, mapFrame(m));
    assert.ok(layout(m, chart).camps.length > T.settled, `${m.id}: more spots than camps`);
  }
  // a camp's gifts are its coast's
  const w = new Voyage('cyclades', cyclades, { ...quiet, debug: true });
  const q = w.places.find((o) => o.kind === 'tribe'), T = MAPS.find((o) => o.id === 'cyclades').tribes;
  assert.equal(q.noun, 'Camp');
  for (let i = 0; i < 200; i++) { const f = tribeFind(q, { crew: 30, crewMax: 40, wounded: 0 }, 0.4 + i / 1000); if (f.items && !Object.keys(f.items).some((id) => ITEMS[id].rare)) for (const id of Object.keys(f.items)) assert.ok(T.gifts.includes(id), id); }
  assert.ok(w.voyageInfo().sites.find((o) => o.id === q.id).noun === 'Camp');
});

test('shore: coasters run between the villages and towns, and another sets out when one is in', () => {
  const w = new Voyage('strait', polys, { debug: true });
  const coasters = () => [...w.ships.values()].filter((s) => s.ai?.coaster && !s.ai.extra && !s.sinking);
  const want = MAPS.find((m) => m.id === 'strait').traffic.coasters;
  assert.ok(want > 0);
  assert.equal(coasters().length, want);
  for (const c of coasters()) {
    const to = w.points.get(c.ai.dest);
    assert.ok(SITE_KINDS_SETTLED(to), `${c.name} is bound for a village or town`);
    assert.equal(c.faction, 'trade');
    assert.equal(c.ai.role, 'trader');
    const end = c.ai.route.at(-1);
    assert.ok(Math.hypot(end[0] - to.x, end[1] - to.y) < 200, 'her way ends there');
  }
  const one = coasters()[0];
  one.ai.arrived = true;
  for (let i = 0; i < 3 / DT; i++) w.tick();
  assert.ok(!w.ships.has(one.id));
  assert.equal(coasters().length, want);
});

test('shore: a captain long alone at sea has a ship come over the horizon to her', () => {
  const w = new Voyage('cyclades', cyclades, { debug: true });
  for (const k of Object.keys(w.npcCounts)) w.npcCounts[k] = 0;
  for (const s of [...w.ships.values()]) if (s.ai) w.ships.delete(s.id);
  const p = w.join({ name: 'T' });
  // well out on open water
  let at = null;
  for (let k = 0; k < 4000 && !at; k++) {
    const x = Math.random() * w.chart.frame.w, y = Math.random() * w.chart.frame.h;
    if (w.chart.dist(x, y) > 900 && !w.offChart(x, y) && x > 3000 && y > 3000 && x < w.chart.frame.w - 3000 && y < w.chart.frame.h - 3000) at = [x, y];
  }
  assert.ok(at);
  const s = p.ship, others = () => [...w.ships.values()].filter((o) => o !== s && o.ai && !o.sinking);
  const hold = () => { s.x = at[0]; s.y = at[1]; s.heading = 0; s.speed = 40; s.sail = 0; };
  for (let i = 0; i < 40 / DT; i++) { hold(); w.tick(); }
  assert.equal(others().length, 0, 'nothing yet');
  for (let i = 0; i < 6 / DT; i++) { hold(); w.tick(); }
  const [b] = others();
  assert.ok(b?.ai.coaster && b.ai.extra, 'a coaster comes');
  assert.ok(Math.hypot(b.x - s.x, b.y - s.y) > VIEW, 'from out of her sight');
  let near = Infinity;
  for (let i = 0; i < 90 / DT && near > 1000; i++) { hold(); w.tick(); near = Math.min(near, Math.hypot(b.x - s.x, b.y - s.y)); }
  assert.ok(near <= 1000, `she comes within hail (${Math.round(near)})`);
  // one at a time, and not counted against the map's traffic
  assert.equal(others().length, 1);
  w.npcCounts.coaster = 1;
  w.restock();
  assert.equal(others().filter((o) => o.ai.coaster && !o.ai.extra).length, 1, 'the map still has its own coaster');
});

test('shore: fishing boats put out from the villages and towns, work their grounds and come home', () => {
  const w = new Voyage('strait', polys, { debug: true });
  const fishers = () => [...w.ships.values()].filter((s) => s.ai?.fisher && !s.sinking);
  const want = MAPS.find((m) => m.id === 'strait').traffic.fishers;
  assert.ok(want > 0);
  assert.equal(fishers().length, want);
  for (const f of fishers()) {
    const home = w.points.get(f.ai.home);
    assert.ok(SITE_KINDS_SETTLED(home), `${f.name} is out of a village or town`);
    assert.equal(f.faction, 'trade');
    assert.equal(f.ai.role, 'trader', 'she sails, runs and strikes as a merchantman does');
    const end = f.ai.route.at(-1);
    assert.ok(Math.hypot(end[0] - home.x, end[1] - home.y) < 5, 'her way ends at home');
  }
  // gone home: another puts out
  const one = fishers()[0];
  one.ai.arrived = true;
  for (let i = 0; i < 3 / DT; i++) w.tick();
  assert.ok(!w.ships.has(one.id));
  assert.equal(fishers().length, want);
  // none put out from a place burned out
  for (const q of w.places) q.sacked = true;
  for (const f of fishers()) f.ai.arrived = true;
  for (let i = 0; i < 3 / DT; i++) w.tick();
  assert.equal(fishers().length, 0);
});
