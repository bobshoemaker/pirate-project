// Reputation and contracts: what a captain does counts on the traders' contracts once she gets home with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { Voyage } from '../src/sim/voyage.js';
import { Ship } from '../src/sim/ship.js';
import { ITEMS } from '../src/sim/inventory.js';
import { TRADERS, CONTRACTS, ACTIVE, TIERS, REP_GOLD, progress, contractById, earnRep, tierOf } from '../src/sim/traders.js';
import { DEEDS, deed, bankDeeds, shipKind } from '../src/sim/deeds.js';
import { traderMenu } from '../src/client/traders.js';
import polys from '../assets/maps/strait.js';

const options = { freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } }, chart = new World(options).chart;
const setup = (profile = {}) => { const w = new World({ ...options, chart }), p = w.join(profile); return { w, p }; };
const cmd = (w, p, msg) => w.command(p.id, { c: 'inventory', ...msg });
const clone = (v) => JSON.parse(JSON.stringify(v));
/** A trader's standing with just these contracts open. */
const open = (id, active, rep = 0) => progress({ v: 2, rep, active }, id);

test('contracts: every trader has contracts at each tier, each for a deed there is, with a reward', () => {
  const ids = new Set();
  assert.deepEqual(Object.keys(CONTRACTS).sort(), Object.keys(TRADERS).sort());
  for (const [id, list] of Object.entries(CONTRACTS)) {
    assert.ok(list.filter((c) => c.tier === 1).length >= ACTIVE, `${id} has enough to fill the board at tier I`);
    for (let tier = 1; tier <= 3; tier++) assert.ok(list.some((c) => c.tier === tier), `${id} tier ${tier}`);
    for (const c of list) {
      assert.ok(!ids.has(c.id)); ids.add(c.id);
      assert.ok(c.id.startsWith(id + '_'));
      assert.ok(Object.hasOwn(DEEDS, c.deed), c.deed);
      assert.ok(c.n >= 1 && c.rep > 0 && c.name && c.text);
      assert.equal(contractById(c.id), c);
    }
  }
  assert.deepEqual([0, 99, 100, 299, 300, 5000].map(tierOf), [1, 1, 2, 2, 3, 3]);
});

test('contracts: a new captain has two open with each trader, and old saves keep the tier their deliveries earned', () => {
  const { p } = setup();
  for (const id of Object.keys(TRADERS)) {
    const st = p.profile.traders[id];
    assert.equal(st.v, 2); assert.equal(st.rep, 0); assert.equal(st.tier, 1);
    assert.equal(st.active.length, ACTIVE);
    for (const a of st.active) { assert.equal(contractById(a.id).tier, 1); assert.equal(a.have, 0); }
  }
  assert.equal(progress({ completed: ['mara_1'] }, 'mara').rep, TIERS[1]);
  assert.equal(progress({ completed: ['mara_1', 'mara_2'] }, 'mara').tier, 3);
  assert.equal(progress({ completed: ['mara_2'] }, 'mara').tier, 1, 'out of order counts for nothing');
  // what was saved is cleaned: no other trader's contracts, no doubles, no more than ACTIVE, no more than asked
  const st = progress({ v: 2, rep: 50, active: [{ id: 'tom_rich', have: 1 }, { id: 'mara_salvage', have: 99 }, { id: 'mara_salvage', have: 1 }, { id: 'bad' }, { id: 'mara_mod' }, { id: 'mara_sound' }], done: { mara_mod: 2, tom_rich: 4, bad: 1, mara_sound: -3 } }, 'mara');
  assert.deepEqual(st.active, [{ id: 'mara_salvage', have: 2 }, { id: 'mara_mod', have: 0 }]);
  assert.deepEqual(st.done, { mara_mod: 2 });
  assert.equal(progress({ v: 2, rep: -5 }, 'mara').rep, 0);
});

test('contracts: claimed once and only when done; the reward is reputation, and another contract takes its place', () => {
  const { w, p } = setup({ gold: 200 });
  const a = p.profile.traders.inez.active[0], c = contractById(a.id);
  for (const contract of [a.id, 'inez_rich', 'tom_rich', 'bad', undefined]) {
    const before = clone(p.profile); cmd(w, p, { action: 'claim', trader: 'inez', contract }); assert.deepEqual(clone(p.profile), before, contract);
  }
  p.profile.traders.inez.active[0].have = c.n;
  const others = clone(p.profile.traders); delete others.inez;
  cmd(w, p, { action: 'claim', trader: 'inez', contract: a.id, rep: 9999, reward: 9999 });
  const st = p.profile.traders.inez;
  assert.equal(st.rep, c.rep); assert.equal(st.done[a.id], 1);
  assert.equal(st.active.length, ACTIVE); assert.ok(!st.active.some((x) => x.id === a.id), 'a fresh one is offered first');
  assert.equal(p.profile.gold, 200);
  const after = clone(p.profile.traders); delete after.inez; assert.deepEqual(after, others);
  const before = clone(p.profile); cmd(w, p, { action: 'claim', trader: 'inez', contract: a.id }); assert.deepEqual(clone(p.profile), before);
  // saved and loaded again, it is all still there
  w.checkpoint(p); const { p: q } = setup(clone(p.profile));
  assert.deepEqual(q.profile.traders.inez, st);
});

test('contracts: reputation raises the tier, which opens more contracts and stock', () => {
  const { w, p } = setup({ gold: 5000 });
  p.profile.traders.inez = open('inez', [{ id: 'inez_search', have: 4 }], 90);
  w.command(p.id, { c: 'inventory', action: 'claim', trader: 'inez', contract: 'inez_search' });
  assert.equal(p.profile.traders.inez.rep, 115); assert.equal(p.profile.traders.inez.tier, 2);
  cmd(w, p, { action: 'buy', trader: 'inez', item: 'boost' });
  assert.ok(p.profile.inventory.stash.boost >= 1, 'tier II stock is for sale');
  const profile = { traders: { mara: open('mara', [], 280) } };
  assert.match(earnRep(profile, 'mara', 20), /tier III/);
  assert.equal(earnRep(profile, 'mara', 20), '', 'no news without a new tier');
  // at tier III every contract may come up, but never more than ACTIVE at once
  for (let i = 0; i < 20; i++) {
    const st = profile.traders.mara; assert.equal(st.active.length, ACTIVE);
    const a = st.active[0]; a.have = contractById(a.id).n;
    st.active.shift(); st.done[a.id] = (st.done[a.id] || 0) + 1; earnRep(profile, 'mara', 0);
  }
  assert.deepEqual(Object.keys(profile.traders.mara.done).sort(), CONTRACTS.mara.map((c) => c.id).sort(), 'they take turns');
});

test('reputation: selling a trader the goods they want earns it, by price; fencing and resale earn none', () => {
  const { w, p } = setup();
  const inv = p.profile.inventory;
  inv.cargo = { fruit: 3 };
  cmd(w, p, { action: 'sell', trader: 'inez', item: 'fruit', qty: 3 });
  assert.equal(p.profile.traders.inez.rep, 0, 'goods in the hold are not in the stash');
  inv.stash.silk = 2; inv.stash.mahogany = 1; inv.stash.repair = 1;
  cmd(w, p, { action: 'sell', trader: 'elias', item: 'silk', qty: 2 });
  assert.equal(p.profile.traders.elias.rep, Math.floor(ITEMS.silk.price * 2 / REP_GOLD));
  cmd(w, p, { action: 'sell', trader: 'tom', item: 'mahogany' });
  assert.equal(p.profile.traders.tom.rep, 0, 'what Old Tom only fences earns no trust');
  assert.equal(p.profile.traders.mara.rep, 0);
  cmd(w, p, { action: 'sell', trader: 'inez', item: 'repair' });
  assert.equal(p.profile.traders.inez.rep, 0, 'selling back what was bought earns none');
});

test('deeds: at home they count at once, on the contracts that ask for them, up to what they ask', () => {
  const { p } = setup();
  p.profile.traders.mara = open('mara', [{ id: 'mara_salvage' }, { id: 'mara_mod' }]);
  p.profile.traders.elias = open('elias', [{ id: 'elias_board' }, { id: 'elias_merchant' }]);
  p.profile.traders.nessa = open('nessa', [{ id: 'nessa_board' }, { id: 'nessa_recruit' }]);
  deed(p, 'salvage', 5); deed(p, 'board'); deed(p, 'nope'); deed(p, 'recruit', 0); deed(p, 'recruit', -4);
  assert.deepEqual(p.profile.traders.mara.active, [{ id: 'mara_salvage', have: 2 }, { id: 'mara_mod', have: 0 }]);
  assert.equal(p.profile.traders.elias.active[0].have, 1, 'one deed counts for every trader that asks for it');
  assert.equal(p.profile.traders.nessa.active[0].have, 1);
  assert.equal(p.profile.traders.nessa.active[1].have, 0);
  const done = bankDeeds(p.profile, { board: 1, sink_merchant: 2 });
  assert.deepEqual(done.map(([t, c]) => [t, c.id]).sort(), [['elias', 'elias_merchant'], ['nessa', 'nessa_board']]);
  assert.deepEqual(bankDeeds(p.profile, { board: 1 }), [], 'one already done is not done again');
});

test('deeds: the kind of ship sunk', () => {
  const s = (ai, extra = {}) => Object.assign(new Ship({ cls: 'sloop', battery: 'light', upgrades: [] }), { ai }, extra);
  assert.equal(shipKind(s({ role: 'trader' })), 'merchant');
  assert.equal(shipKind(s({ role: 'navy' })), 'navy');
  assert.equal(shipKind(s({ role: 'escort' })), 'navy');
  assert.equal(shipKind(s({ role: 'raider' })), 'pirate');
  assert.equal(shipKind(s({ role: 'navy', treasure: true })), 'treasure');
  assert.equal(shipKind(s({ role: 'trader' }, { owner: 'someone' })), null, 'a captain’s ship counts for nothing');
  assert.equal(shipKind(s({ role: 'prize' })), null);
});

/** A captain at sea on a voyage, her deeds still to come. */
function atSea(traders = {}) {
  const w = new Voyage('strait', polys, { npcs: { trader: 0, navy: 0, raider: 0 } });
  const p = w.join({ name: 'Anne', gold: 100 });
  Object.assign(p.profile.traders, traders);
  return { w, p };
}

test('deeds: at sea they are written in the voyage log, and count only when she gets out with them', () => {
  const { w, p } = atSea({ elias: open('elias', [{ id: 'elias_merchant' }, { id: 'elias_board' }]), inez: open('inez', [{ id: 'inez_escape' }, { id: 'inez_full' }]) });
  const q = new Ship({ cls: 'trader', battery: 'light', upgrades: [] });
  q.ai = { role: 'trader' }; q.x = p.ship.x + 60; q.y = p.ship.y; w.ships.set(q.id, q);
  q.lastHit = { by: p.ship.id, t: w.t }; q.hull = 0; q.sinking = true; w.onSinking(q);
  deed(p, 'sink_merchant');
  assert.equal(p.profile.traders.elias.active[0].have, 0, 'nothing counts while she is at sea');
  assert.ok(p.voyage.deeds.sink_merchant >= 1);
  w.finish(p, 'escaped');
  assert.equal(p.profile.traders.elias.active[0].have, 2);
  assert.equal(p.profile.traders.inez.active[0].have, 1, 'getting out is a deed of its own');
  assert.ok(p.voyage.done.contracts.some((c) => c.trader === TRADERS.elias.name && c.name === contractById('elias_merchant').name), 'the end of the voyage tells her what she finished');
});

test('deeds: a captain sunk at sea has nothing to show for what she did', () => {
  const { w, p } = atSea({ elias: open('elias', [{ id: 'elias_merchant' }, { id: 'elias_board' }]) });
  deed(p, 'sink_merchant', 2); deed(p, 'board');
  w.finish(p, 'sunk');
  assert.deepEqual(p.profile.traders.elias.active, [{ id: 'elias_merchant', have: 0 }, { id: 'elias_board', have: 0 }]);
});

test('deeds: a part fitted counts once for each piece and kind of work, so fitting it again earns nothing', () => {
  const { w, p } = setup(), inv = p.profile.inventory;
  p.profile.traders.mara = open('mara', [{ id: 'mara_mod' }, { id: 'mara_salvage' }]);
  inv.stash.battery_long = 1; inv.stash.part_sights = 1; inv.stash.part_bored = 1;
  cmd(w, p, { action: 'move', source: 'stash', destination: 'stash', from: 0, to: 0 });     // lays them out in the stash
  const at = () => inv.layout.stash.findIndex((e) => e && e.replace('~', '').startsWith('battery_long'));
  const fit = (part) => cmd(w, p, { action: 'fitPart', bag: 'stash', index: at(), part, partBag: 'stash', partIndex: inv.layout.stash.indexOf(part) });
  fit('part_sights');
  assert.equal(p.profile.traders.mara.active[0].have, 1);
  cmd(w, p, { action: 'removePart', bag: 'stash', index: at(), work: 'sights' });
  fit('part_sights');
  assert.equal(p.profile.traders.mara.active[0].have, 1, 'the same work again on the same piece');
  fit('part_bored');
  assert.equal(p.profile.traders.mara.active[0].have, 2);
});

test('trader screen: contracts with their progress, a claim when done, and standing as a gauge', () => {
  const { w, p } = setup();
  p.profile.traders.tom = open('tom', [{ id: 'tom_pirate', have: 1 }, { id: 'tom_fort', have: 1 }], 150);
  let html = traderMenu(w.me(p), 'tom', 'contracts');
  assert.match(html, /Rivals/); assert.match(html, /1 \/ 2/); assert.match(html, /Not done yet/);
  assert.match(html, /Claim · \+35 reputation/);
  assert.match(html, /data-action="claim" data-trader="tom" data-contract="tom_fort"/);
  assert.match(html, /<div class="bar"><i style="width:25%"><\/i><\/div>/, '150 is a quarter of the way from tier II at 100 to tier III at 300');
  assert.doesNotMatch(html, /<progress/);
  html = traderMenu(w.me(p), 'mara', 'stock');
  assert.match(html, /1 reputation for every 10 gold/);
  assert.doesNotMatch(traderMenu(w.me(p), null), /deliver/i);
});
