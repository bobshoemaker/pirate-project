// Rare finds: curiosities from one kind of place each, wanted by one trader the captain has to find out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { World } from '../src/sim/world.js';
import { Ship } from '../src/sim/ship.js';
import { ITEMS, iconFor, footprint, initInventory } from '../src/sim/inventory.js';
import { TRADERS, sellPrice, progress } from '../src/sim/traders.js';
import { RARES, RARE_PLACES, RARE_FENCE, RARITIES, LEGENDARY, isRare, raresAt, rareFind, rarePick, rareRep, rareNotes } from '../src/sim/rares.js';
import { holdOf, lotsIn } from '../src/sim/plunder.js';
import { exploreFind } from '../src/sim/settlements.js';
import { traderMenu } from '../src/client/traders.js';

const options = { freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } }, chart = new World(options).chart;
const setup = (profile = {}) => { const w = new World({ ...options, chart }), p = w.join(profile); return { w, p }; };
const cmd = (w, p, msg) => w.command(p.id, { c: 'inventory', ...msg });
const said = (w, p, msg) => { w.drain?.(); cmd(w, p, msg); return (w.drain?.() || []).filter((e) => e.t === 'toast').map((e) => e.text).join(' '); };
const IDS = Object.keys(RARES);

test('rare finds: fifty and more, each wanted by one trader and found in one kind of place, each with its picture', () => {
  assert.ok(IDS.length >= 45, `${IDS.length} rare finds`);
  assert.equal(new Set(IDS.map((id) => RARES[id].name)).size, IDS.length, 'no two share a name');
  for (const id of IDS) {
    const r = RARES[id], d = ITEMS[id];
    assert.ok(TRADERS[r.buyer], id); assert.ok(RARE_PLACES[r.from], id);
    assert.equal(d.kind, 'loot'); assert.ok(d.rare); assert.equal(d.price, r.price); assert.ok(d.description.length > 40);
    assert.deepEqual(footprint(id), r.size);
    assert.ok(!new RegExp(Object.values(TRADERS).map((t) => t.name.split(' ')[0]).join('|')).test(d.description), `${id} names its trader`);
    assert.ok(existsSync(new URL(`../assets/inventory/${iconFor(id)}.png`, import.meta.url)), `${id}: no picture`);
    assert.ok(isRare(id));
    assert.ok(RARITIES[r.rarity], id); assert.equal(d.rarity, r.rarity);
  }
  assert.equal(new Set(IDS.map(iconFor)).size, IDS.length, 'each picture its own');
  for (const t of Object.keys(TRADERS)) assert.ok(IDS.filter((id) => RARES[id].buyer === t).length >= 5, t);
  for (const place of Object.keys(RARE_PLACES)) assert.ok(raresAt(place).length >= 2, place);
  assert.ok(!isRare('silver') && !isRare('__proto__') && !isRare(undefined));
});

test('rare finds: three rarities, every place has one of each; the legends are set aside', () => {
  assert.deepEqual(Object.keys(RARITIES), ['common', 'rare', 'epic']);
  const tiers = Object.keys(RARITIES);
  for (let i = 1; i < tiers.length; i++) {
    assert.ok(RARITIES[tiers[i]].weight < RARITIES[tiers[i - 1]].weight, 'rarer is less likely');
    assert.ok(RARITIES[tiers[i]].rep > RARITIES[tiers[i - 1]].rep, 'rarer earns more trust');
  }
  // prices rise with rarity: the dearest of each is cheaper than the cheapest of the next
  const price = (k) => IDS.filter((id) => RARES[id].rarity === k).map((id) => RARES[id].price);
  for (let i = 1; i < tiers.length; i++) assert.ok(Math.max(...price(tiers[i - 1])) <= Math.min(...price(tiers[i])), tiers[i]);
  for (const place of Object.keys(RARE_PLACES)) for (const k of tiers) assert.ok(raresAt(place).some((id) => RARES[id].rarity === k), `${place}: no ${k}`);
  // the legends are kept for later, out of the game: none is an item, and none turns up
  assert.equal(Object.keys(LEGENDARY.finds).length, 10);
  for (const id of Object.keys(LEGENDARY.finds)) { assert.ok(!isRare(id) && !ITEMS[id], id); assert.equal(LEGENDARY.finds[id].rarity, 'legendary'); }
  // a captain who found one before they were set aside is paid its worth
  const profile = { gold: 10, loadout: { cls: 'sloop', battery: 'light', upgrades: [] }, inventory: { version: 2, stash: { holy_grail: 1, cheese: 1 }, cargo: { trident: 1 }, ships: ['sloop'], shotGiven: true, swivelShotGiven: true, layout: { stash: [], cargo: [] } } };
  initInventory(profile);
  assert.equal(profile.gold, 10 + LEGENDARY.finds.holy_grail.price + LEGENDARY.finds.trident.price);
  assert.deepEqual(profile.inventory.stash, { cheese: 1 }); assert.deepEqual(profile.inventory.cargo, {});
  // drawn by weight: commons most of the time, an epic now and then
  const n = {}; for (let i = 0; i < 20000; i++) { const k = RARES[rarePick('castle')].rarity; n[k] = (n[k] || 0) + 1; }
  const all = tiers.reduce((w, k) => w + RARITIES[k].weight, 0);
  for (const k of tiers) assert.ok(Math.abs(n[k] / 20000 - RARITIES[k].weight / all) < 0.015, `${k}: ${n[k]}`);
  assert.equal(RARES[rarePick('castle', () => 0.999)].rarity, 'epic');
  assert.equal(RARES[rarePick('castle', () => 0)].rarity, 'common');
});

test('rare finds: one turns up at a place by its chance, and only what is found there', () => {
  for (const place of Object.keys(RARE_PLACES)) {
    const seen = new Set();
    for (let i = 0; i < 6000; i++) { const id = rareFind(place); if (id) { assert.equal(RARES[id].from, place); seen.add(id); } }
    assert.equal(seen.size, raresAt(place).length, `${place}: every one of its finds turns up`);
  }
  assert.equal(rareFind('fort', () => 0.99), null, 'unlucky');
  assert.equal(rareFind('nowhere', () => 0), null);
});

test('rare finds: in the holds of the ships that carry them, and always one in the treasure galleon', () => {
  const ship = (ai, extra = {}) => Object.assign(new Ship({ cls: 'trader', battery: 'light', upgrades: [] }), { ai, cargo: 100 }, extra);
  const rares = (s) => lotsIn(holdOf(s)).filter(isRare);
  for (let i = 0; i < 6; i++) {
    const g = rares(ship({ role: 'trader', treasure: true }, { treasure: { silver: 1 } }));
    assert.equal(g.length, 1); assert.equal(RARES[g[0]].from, 'galleon');
  }
  const random = Math.random;
  try {
    Math.random = () => 0.01;
    for (const [role, place] of [['trader', 'merchant'], ['navy', 'warship'], ['escort', 'warship'], ['raider', 'pirate']]) {
      const r = rares(ship({ role }));
      assert.ok(r.length >= 1 && r.every((id) => RARES[id].from === place), `${role}: ${r}`);
    }
    assert.deepEqual(rares(ship({ role: 'trader' }, { owner: 'x' })), [], 'a captain’s ship has only what she loaded');
  } finally { Math.random = random; }
});

test('rare finds: a party ashore comes back with one now and then', () => {
  const q = { kind: 'village', name: 'Little Bay' }, s = { crew: 10, crewMax: 10, wounded: 0 };
  const f = exploreFind(q, s, 0.01, (a) => a[0]);
  const [id] = Object.keys(f.items);
  assert.equal(RARES[id].from, 'market'); assert.match(f.text, /something odd/);
  assert.ok(!Object.keys(exploreFind(q, s, 0.2, (a) => a[0]).items || {}).some(isRare));
});

test('rare finds: shown to a trader, they say whether they want it, and the captain remembers', () => {
  const id = 'gun_mold', r = RARES[id], { w, p } = setup({ gold: 0 });
  p.profile.inventory.stash[id] = 2;
  assert.match(said(w, p, { action: 'show', trader: 'nessa', item: id }), /has no use for/);
  assert.deepEqual(p.profile.rares.tried[id], ['nessa']);
  assert.match(said(w, p, { action: 'show', trader: 'tom', item: id }), /still buy it for 72 gold/);
  assert.deepEqual(p.profile.rares.tried[id], ['nessa', 'tom']);
  assert.equal(p.profile.rares.known[id], undefined);
  assert.match(said(w, p, { action: 'show', trader: r.buyer, item: id }), /I’ll give you 180 gold/);
  assert.equal(p.profile.rares.known[id], 'mara'); assert.equal(p.profile.rares.tried[id], undefined);
  assert.equal(p.profile.inventory.stash[id], 2, 'showing it sells nothing'); assert.equal(p.profile.gold, 0);
  // only what is in the stash, only what is rare, only to a trader
  const before = JSON.stringify(p.profile);
  delete p.profile.inventory.stash.fever_bark;
  for (const msg of [{ trader: 'inez', item: 'fever_bark' }, { trader: 'inez', item: 'silver' }, { trader: 'nobody', item: id }, { trader: 'inez', item: '__proto__' }]) cmd(w, p, { action: 'show', ...msg });
  assert.equal(JSON.stringify(p.profile), before);
  // saved and loaded, the notes stay; a forged note is dropped
  w.checkpoint(p); const { p: q } = setup(JSON.parse(JSON.stringify(p.profile)));
  assert.deepEqual(q.profile.rares, { known: { gun_mold: 'mara' }, tried: {} });
  assert.deepEqual(rareNotes({ known: { gun_mold: 'tom', saffron: 'inez', silver: 'tom' }, tried: { bone_saw: ['inez', 'mara', 'mara', 'ghost'], saffron: ['tom'] } }, Object.keys(TRADERS)),
    { known: { saffron: 'inez' }, tried: { bone_saw: ['mara'] } });
});

test('rare finds: the trader who wants one pays full price and the reputation of its rarity; Old Tom fences the rest for little', () => {
  const { w, p } = setup({ gold: 0 }), stash = p.profile.inventory.stash;
  stash.letter_marque = 2; stash.crucifix = 1; stash.saffron = 1;
  for (const t of ['mara', 'inez', 'nessa']) cmd(w, p, { action: 'sell', trader: t, item: 'letter_marque' });
  assert.equal(stash.letter_marque, 2, 'no one else will buy it'); assert.equal(p.profile.gold, 0);
  cmd(w, p, { action: 'sell', trader: 'elias', item: 'letter_marque', qty: 2 });
  assert.equal(p.profile.gold, 480); assert.equal(p.profile.traders.elias.rep, 2 * RARITIES.rare.rep); assert.equal(rareRep('letter_marque'), RARITIES.rare.rep);
  assert.equal(p.profile.rares.known.letter_marque, 'elias', 'selling it to them is finding out too');
  cmd(w, p, { action: 'sell', trader: 'tom', item: 'saffron' });
  assert.equal(p.profile.gold, 480 + Math.floor(200 * RARE_FENCE)); assert.equal(p.profile.traders.tom.rep, 0);
  cmd(w, p, { action: 'sell', trader: 'tom', item: 'crucifix' });
  assert.equal(p.profile.gold, 480 + 80 + 420, 'his own he pays in full'); assert.equal(p.profile.traders.tom.rep, RARITIES.epic.rep);
  // the tier bonus as for trade goods
  assert.equal(sellPrice('rutter', { elias: progress({ v: 2, rep: 300 }, 'elias') }, 'elias'), Math.floor(420 * 1.2));
  assert.equal(sellPrice('rutter', {}, 'mara'), 0);
});

test('rare finds on the trader screen: a Show button until the buyer is known, and never the buyer before then', () => {
  const { w, p } = setup();
  p.profile.inventory.stash.ambergris = 1; p.profile.inventory.stash.narwhal_tusk = 1;
  let view = w.me(p);
  for (const t of Object.keys(TRADERS)) {
    const html = traderMenu(view, t, 'sell');
    assert.match(html, /data-action="showRare" data-item="ambergris"/, t);
    assert.doesNotMatch(html, /WANTED HERE/, t);
  }
  // Old Tom names his fence price but sells nothing unseen: a find he wants himself pays him in full
  assert.match(traderMenu(view, 'tom', 'sell'), /buy it for 152 gold each, or pay more if it’s something he wants/);
  assert.doesNotMatch(traderMenu(view, 'tom', 'sell'), /data-action="tradeSell" data-item="ambergris"/);
  assert.doesNotMatch(traderMenu(view, 'elias', 'sell'), /data-action="tradeSell" data-item="ambergris"/);
  cmd(w, p, { action: 'show', trader: 'mara', item: 'ambergris' });
  view = w.me(p);
  assert.match(traderMenu(view, 'mara', 'sell'), /Mara Vane has no use for it/);
  cmd(w, p, { action: 'show', trader: 'elias', item: 'ambergris' });
  view = w.me(p);
  assert.match(traderMenu(view, 'elias', 'sell'), /EPIC FIND<\/b> · WANTED HERE[\s\S]*Ambergris[\s\S]*380 gold each · 50 reputation each/);
  assert.doesNotMatch(traderMenu(view, 'inez', 'sell'), /Ambergris/, 'no one else is asked any more');
  assert.match(traderMenu(view, 'tom', 'sell'), /Elias Rook pays more[\s\S]*data-action="tradeSell" data-item="ambergris"/);
  cmd(w, p, { action: 'show', trader: 'tom', item: 'narwhal_tusk' });
  assert.match(traderMenu(w.me(p), 'tom', 'sell'), /WANTED HERE[\s\S]*Narwhal tusk[\s\S]*420 gold each[\s\S]*data-action="tradeSell" data-item="narwhal_tusk"/, 'a find Tom wants himself pays in full once shown');
});
