import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { ITEMS, item, cleanBag, footprint, fittedLots, moddedLoot, lootGrades, gradeName, entryId, cargoWeight } from '../src/sim/inventory.js';
import { BATTERY, UPGRADES, WORK, MAX_MODS, workFits, withWork, withGrade, gradeOf, computeStats, validLoadout, baseOf } from '../src/ships.js';
import { partsFor, fitWhy, partId } from '../src/sim/parts.js';
import { TRADERS, progress, ownerOf } from '../src/sim/traders.js';

const options = { freeRoam: true, npcs: { trader: 0, navy: 0, raider: 0 } }, chart = new World(options).chart;
const setup = () => { const w = new World({ ...options, chart }), p = w.join({}); return { w, p }; };
const cmd = (w, p, msg) => w.command(p.id, { c: 'inventory', ...msg });

/** Every allowed set of mods on a plain piece, pristine (so with all three slots to fill): their ids, the plain one first. */
function variants(id, plain, isBattery) {
  const ws = Object.keys(WORK).filter((w) => workFits(w, isBattery ? plain[id] : null, isBattery ? null : plain[id]));
  const out = [id], grow = (at, from) => { if (gradeOf(at) - (at.split('+').length - 1) <= 0) return; for (let i = from; i < ws.length; i++) { const n = withWork(at, ws[i]); out.push(n); grow(n, i + 1); } };
  grow(withGrade(id, 3), 0);
  return out;
}

test('parts: a piece is named by its condition and its mods in order, and only allowed ones are known', () => {
  assert.equal(withWork('long', 'sights'), 'long+sights');
  assert.equal(withWork('long+sights', 'bored'), 'long+bored+sights');
  assert.ok(Object.hasOwn(BATTERY, 'long+bored+sights'));
  for (const bad of ['long+sights+bored', 'long+bored+bored', 'long+fine', 'long+bored+sights+tackle', 'nothing+bored', 'long+', 'long#2', 'long#4', 'long#1+bored+sights', 'long+bored#3']) assert.ok(!Object.hasOwn(BATTERY, bad), bad);
  // condition: a worn piece takes one mod, a sound one two, a pristine one three
  assert.ok(Object.hasOwn(BATTERY, 'long#1+bored') && Object.hasOwn(BATTERY, 'long#3+bored+sights+tackle'));
  assert.equal(withWork('long#3+sights', 'bored'), 'long#3+bored+sights');
  assert.equal(withGrade('long+bored', 1), 'long#1+bored');
  assert.equal(withGrade('long#1', 2), 'long');
  assert.equal(gradeName('battery_long#1'), 'Worn'); assert.equal(gradeName('battery_long'), 'Sound'); assert.equal(gradeName('upgrade_ribs#3'), 'Pristine');
  assert.ok(item('battery_long#3').price > item('battery_long').price && item('battery_long#1').price < item('battery_long').price);
  // the name a player sees is the plain one: condition and mods are shown beside it
  assert.equal(item('battery_long#3+bored+sights').name, ITEMS.battery_long.name);
  assert.equal(item('upgrade_ribs#1+fine').name, ITEMS.upgrade_ribs.name);
  assert.ok(Object.hasOwn(UPGRADES, 'ribs+eased+fine'));
  assert.ok(!Object.hasOwn(UPGRADES, 'ribs+bored'));
  assert.ok(!Object.hasOwn(UPGRADES, 'chasers+fine'), 'a count is not made a third more');
  assert.ok(!Object.hasOwn(UPGRADES, 'gunners+lightened'), 'nothing to lighten');
  assert.ok(!Object.hasOwn(UPGRADES, 'copper+eased') || UPGRADES.copper.mods.turn < 1);
  // only the plain ones are listed, and the tables can't be changed
  assert.equal(Object.keys(BATTERY).length, 7);
  assert.ok(!Object.keys(ITEMS).some((k) => /[+#]/.test(k)));
  assert.throws(() => { 'use strict'; BATTERY.long = null; });
  // as items: the plain one's room, picture and trader, and a value that counts the work
  const d = item('battery_long+bored');
  assert.equal(d.kind, 'battery');
  assert.deepEqual(footprint('battery_light+sights'), footprint('battery_light'));
  assert.deepEqual(footprint('upgrade_ribs+fine'), footprint('upgrade_ribs'));
  assert.equal(d.icon, ITEMS.battery_long.icon);
  assert.ok(d.price > ITEMS.battery_long.price);
  assert.equal(ownerOf('upgrade_ribs+fine'), 'mara');
  assert.equal(ownerOf('upgrade_gunners+fine'), 'nessa');
  assert.deepEqual(cleanBag({ 'battery_long+bored': 1, 'battery_long+nonsense': 1 }), { 'battery_long+bored': 1 });
  assert.ok(validLoadout({ cls: 'sloop', battery: 'medium+bored', upgrades: ['ribs+fine'] }));
  assert.ok(!validLoadout({ cls: 'sloop', battery: 'medium+fine', upgrades: [] }));
  assert.ok(computeStats({ cls: 'sloop', battery: 'medium', upgrades: ['ribs', 'ribs+fine'] }, 4).problems.some((x) => /twice/.test(x)));
});

test('parts: no mods, even three on a pristine piece, make it much better than it was', () => {
  for (const id of Object.keys(BATTERY)) {
    const B = BATTERY[id];
    for (const v of variants(id, BATTERY, true)) {
      const M = BATTERY[v];
      assert.ok(M.power / M.reload <= 1.1 * B.power / B.reload + 1e-9, `${v}: firepower`);
      assert.ok(M.power <= 1.1 * B.power + 1e-9 && M.reload >= 0.92 * B.reload - 1e-9, `${v}: power and reload`);
      assert.ok(M.spread >= 0.85 * B.spread - 1e-9 && M.range <= 1.05 * B.range + 1e-9, `${v}: spread and range`);
      assert.ok(M.weight >= 0.8 * B.weight - 1e-9, `${v}: weight`);
    }
  }
  for (const id of Object.keys(UPGRADES)) {
    const U = UPGRADES[id];
    for (const v of variants(id, UPGRADES, false)) {
      const M = UPGRADES[v];
      for (const [k, x] of Object.entries(U.mods)) {
        const was = Math.abs(x - (['upwind', 'surgeon'].includes(k) ? 0 : 1)), now = Math.abs(M.mods[k] - (['upwind', 'surgeon'].includes(k) ? 0 : 1));
        assert.ok(now <= was * 4 / 3 + 1e-3, `${v}: ${k} at most a third more`);
      }
      assert.ok(M.weight >= U.weight / 2);
    }
  }
  // a whole ship: the best a sloop's broadside can be made, against the best it is plain
  const fire = (l) => { const s = computeStats(l, 4); return s.power / s.reload; };
  const plain = fire({ cls: 'sloop', battery: 'medium', upgrades: ['locks', 'gunners'] });
  const best = Math.max(...variants('medium', BATTERY, true).flatMap((b) => variants('gunners', UPGRADES, false).map((g) => fire({ cls: 'sloop', battery: b, upgrades: ['locks', g] }))));
  assert.ok(best <= plain * 1.2, `best modded broadside ${best.toFixed(3)} against ${plain.toFixed(3)} plain`);
});

/** Lays a bag out (as the game does when it is first looked at) and gives the cell a thing lies in. */
const cellOf = (w, p, bag, id) => { cmd(w, p, { action: 'move', source: bag, destination: bag, from: 0, to: 0 }); return p.profile.inventory.layout[bag].findIndex((e) => e && e.replace('~', '') === id); };

test('parts: a part is a thing of its own, sold by Mara, that suits only what it was made for', () => {
  for (const w of Object.keys(WORK)) {
    const d = ITEMS[partId(w)];
    assert.equal(d.kind, 'part'); assert.deepEqual(footprint(partId(w)), [1, 1]);
    assert.equal(d.price, WORK[w].price); assert.equal(ownerOf(partId(w)), 'mara');
    assert.equal(TRADERS.mara.offers.filter((o) => o.item === partId(w)).length, 1, w);
  }
  assert.deepEqual(partsFor('battery_long'), ['bored', 'sights', 'tackle', 'carriages']);
  assert.deepEqual(partsFor('upgrade_ribs').sort(), ['eased', 'fine', 'lightened']);
  assert.deepEqual(partsFor('jewels'), []);
  assert.equal(fitWhy('battery_long', 'part_sights'), null);
  assert.match(fitWhy('battery_long', 'part_fine'), /for a fitting/);
  assert.match(fitWhy('upgrade_ribs', 'part_sights'), /battery/);
  assert.match(fitWhy('upgrade_gunners', 'part_lightened'), /nothing/);
  assert.match(fitWhy('battery_long+sights', 'part_sights'), /already/);
  assert.match(fitWhy('battery_long#1+sights', 'part_bored'), /Worn: no socket free/);
  assert.match(fitWhy('battery_long', 'jewels'), /not a part/);
  // a piece is worth what it is, and the parts in it
  assert.equal(ITEMS['battery_long+bored+sights'].price, ITEMS.battery_long.price + WORK.bored.price + WORK.sights.price);
});

test('parts: a captain fits a part from the stash into a gun in the stash, where it lies, and takes it out again whole', () => {
  const { w, p } = setup(), inv = p.profile.inventory;
  inv.stash.battery_long = 1; inv.stash.part_sights = 1; inv.stash.part_bored = 1; inv.stash.part_fine = 1;
  const at = cellOf(w, p, 'stash', 'battery_long'), sights = inv.layout.stash.indexOf('part_sights');
  const before = p.profile.gold;
  cmd(w, p, { action: 'fitPart', bag: 'stash', index: at, part: 'part_sights', partBag: 'stash', partIndex: sights });
  assert.equal(inv.layout.stash[at], 'battery_long+sights', 'it stays where it lay');
  assert.equal(inv.stash['battery_long+sights'], 1); assert.ok(!inv.stash.battery_long); assert.ok(!inv.stash.part_sights);
  assert.equal(inv.layout.stash[sights], null, 'the part is gone from its cell');
  assert.equal(p.profile.gold, before, 'it costs nothing to fit');
  cmd(w, p, { action: 'fitPart', bag: 'stash', index: at, part: 'part_bored', partBag: 'stash', partIndex: inv.layout.stash.indexOf('part_bored') });
  assert.equal(inv.layout.stash[at], 'battery_long+bored+sights');
  // what doesn't suit is refused, and nothing changes
  const was = JSON.stringify(inv);
  cmd(w, p, { action: 'fitPart', bag: 'stash', index: at, part: 'part_fine', partBag: 'stash', partIndex: inv.layout.stash.indexOf('part_fine') });
  cmd(w, p, { action: 'fitPart', bag: 'stash', index: at, part: 'part_bored', partBag: 'stash', partIndex: 0 });
  cmd(w, p, { action: 'removePart', bag: 'stash', index: at, work: 'tackle' });
  assert.equal(JSON.stringify(inv), was);
  // out again: the part comes back into the stash, the gun is as it was without it
  cmd(w, p, { action: 'removePart', bag: 'stash', index: at, work: 'sights' });
  assert.equal(inv.layout.stash[at], 'battery_long+bored');
  assert.equal(inv.stash.part_sights, 1);
  assert.ok(inv.layout.stash.includes('part_sights'));
});

test('parts: at sea, only in the hold; at home, between the stash and the hold', () => {
  const { w, p } = setup(), inv = p.profile.inventory;
  inv.stash.upgrade_ribs = 1; inv.stash.part_fine = 1;
  const at = cellOf(w, p, 'stash', 'upgrade_ribs');
  cmd(w, p, { action: 'load', item: 'part_fine' });
  assert.equal(inv.cargo.part_fine, 1);
  // a part in the hold into a fitting in the stash, at home
  cmd(w, p, { action: 'fitPart', bag: 'stash', index: at, part: 'part_fine', partBag: 'cargo', partIndex: inv.layout.cargo.indexOf('part_fine') });
  assert.equal(inv.layout.stash[at], 'upgrade_ribs+fine');
  cmd(w, p, { action: 'load', item: 'upgrade_ribs+fine' });
  w.command(p.id, { c: 'exit' });
  assert.equal(p.inside, false);
  const hold = inv.layout.cargo.findIndex((e) => e && e.startsWith('upgrade_ribs'));
  assert.ok(hold >= 0);
  // at sea: the stash is out of reach, the hold is not
  inv.stash.part_eased = 1;
  cmd(w, p, { action: 'fitPart', bag: 'cargo', index: hold, part: 'part_eased', partBag: 'stash', partIndex: 0 });
  assert.equal(entryId(inv.layout.cargo[hold]), 'upgrade_ribs+fine');
  cmd(w, p, { action: 'removePart', bag: 'cargo', index: hold, work: 'fine' });
  assert.equal(entryId(inv.layout.cargo[hold]), 'upgrade_ribs');
  assert.equal(inv.cargo.part_fine, 1, 'into the hold');
  assert.ok(Math.abs(p.ship.itemCargoWeight - cargoWeight(inv.cargo)) < 1e-9);
});

test('parts: a modified piece is fitted, and its mods make her so', () => {
  const { w, p } = setup(), inv = p.profile.inventory;
  inv.stash['battery_medium+bored'] = 1;
  const before = p.ship.stats.power;
  cmd(w, p, { action: 'equip', item: 'battery_medium+bored', source: 'stash', slot: 'battery', index: 0 });
  assert.equal(p.ship.loadout.battery, 'medium+bored');
  assert.ok(Math.abs(p.ship.stats.power - BATTERY['medium+bored'].power) < 1e-9 && p.ship.stats.power !== before);
  assert.ok(!inv.stash['battery_medium+bored']);
  // and comes off as it went on
  cmd(w, p, { action: 'equip', item: 'battery_light', source: 'stash', slot: 'battery', index: 0 });
  assert.equal(p.ship.loadout.battery, 'light');
  assert.equal(inv.stash['battery_medium+bored'], 1);
});

test('parts: a captain who loses a ship loses what she has fitted, and it floats up in her wreck', () => {
  const lots = fittedLots({ cls: 'sloop', battery: 'long+bored', upgrades: ['ribs+fine', 'swivels'] });
  assert.deepEqual(lots.sort(), ['battery_long+bored', 'upgrade_ribs+fine', 'upgrade_swivels']);
  assert.deepEqual(fittedLots({ cls: 'sloop', battery: 'light', upgrades: [] }), [], 'the free light guns are not worth a crate');
  const { w, p } = setup();
  w.command(p.id, { c: 'exit' });
  assert.equal(p.inside, false, 'at sea');
  p.ship.loadout = { cls: p.ship.cls, battery: 'long+bored', upgrades: ['ribs+fine'] };
  const n = w.crates.size;
  w.onSinking(p.ship);
  const found = [...w.crates.values()].slice(n).flatMap((c) => Object.keys(c.items));
  assert.ok(found.includes('battery_long+bored') && found.includes('upgrade_ribs+fine'), found.join(' '));
  assert.ok(baseOf('long+bored') === 'long');
});

test('parts: a pirate’s guns and fittings are sometimes found with parts in, and nothing else is', () => {
  const bag = { battery_heavy: 2, upgrade_swivels: 1, upgrade_gunners: 1, jewels: 1 };
  assert.deepEqual(moddedLoot(bag, 0), bag);
  let i = 0;
  const seq = [0, 0.99, 0, 0, 0, 0.5, 0, 0];
  const out = moddedLoot(bag, 1, () => seq[i++ % seq.length]);
  assert.equal(out.jewels, 1);
  assert.equal(Object.values(out).reduce((a, b) => a + b, 0), 5);
  for (const id of Object.keys(out)) assert.ok(item(id), id);
  assert.ok(Object.keys(out).some((id) => id.startsWith('battery_heavy+')));
  assert.ok(!Object.keys(out).some((id) => id.startsWith('jewels+')));
});

test('parts: a worn piece has one socket and a pristine one three', () => {
  const { w, p } = setup(), inv = p.profile.inventory;
  inv.stash['battery_heavy#1'] = 1; inv.stash['battery_long#3'] = 1;
  for (const k of ['sights', 'bored', 'tackle', 'carriages']) inv.stash[partId(k)] = 2;
  const fit = (piece, k) => { const at = cellOf(w, p, 'stash', piece); cmd(w, p, { action: 'fitPart', bag: 'stash', index: at, part: partId(k), partBag: 'stash', partIndex: inv.layout.stash.indexOf(partId(k)) }); };
  fit('battery_heavy#1', 'sights'); fit('battery_heavy#1+sights', 'bored');
  assert.equal(inv.stash['battery_heavy#1+sights'], 1, 'a worn piece has one socket');
  for (const [at, k] of [['battery_long#3', 'sights'], ['battery_long#3+sights', 'bored'], ['battery_long#3+bored+sights', 'tackle']]) fit(at, k);
  assert.equal(inv.stash['battery_long#3+bored+sights+tackle'], 1);
  assert.match(fitWhy('battery_long#3+bored+sights+tackle', 'part_carriages'), /no socket free/);
});

test('parts: guns and fittings found at sea come in any condition', () => {
  const seq = [0.1, 0.5, 0.9];
  let i = 0;
  const out = lootGrades({ battery_heavy: 3, jewels: 1 }, () => seq[i++]);
  assert.deepEqual(out, { 'battery_heavy#1': 1, battery_heavy: 1, 'battery_heavy#3': 1, jewels: 1 });
  assert.deepEqual(lootGrades({ 'battery_heavy+bored': 1 }, () => 0), { 'battery_heavy+bored': 1 }, 'what has been worked keeps its condition');
});
