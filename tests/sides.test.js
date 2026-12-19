// Sides, standing and notoriety (src/sim/sides.js; docs/content/PC-008-sides-and-notoriety.md), the hunters the Crown
// sends (Voyage.updateHunters), and the Tally (server/tally.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Voyage } from '../src/sim/voyage.js';
import { hostile, friendly } from '../src/sim/factions.js';
import { initSides, sideCommand, bankNotoriety, claimBounty, titleOf, titlesOf, nextTitle, tierOf, bountyOf, seasonOf,
  NOTORIETY, JOIN_FEE, LETTER, TIERS, SEASON_DAYS, SEASON_START, SEASON_TITLES } from '../src/sim/sides.js';
import { sellPrice } from '../src/sim/traders.js';
import { buildTally, publicTally, boardFor, crownSeasons, giveHonors, cleanName } from '../server/tally.js';
import polys from '../assets/maps/strait.js';
import { sidePanel } from '../src/client/sides.js';

const quiet = { npcs: { trader: 1, navy: 1, raider: 1 } };
const voyage = () => new Voyage('strait', polys, { ...quiet, debug: true });
const sides = (over = {}) => ({ v: 1, notoriety: 0, season: { id: seasonOf(), crown: 0, pirate: 0 }, honors: [], claims: {}, log: [], counted: 2, ...over });
const said = () => { const out = []; const say = (t) => out.push(t); say.out = out; return say; };
const npc = (w, faction) => [...w.ships.values()].find((s) => !s.owner && s.faction === faction && !s.ai?.role?.startsWith('escort'));

test('an old save loses its side: no more hidden truce with the raiders', () => {
  const w = voyage();
  const p = w.join({ name: 'Old', gold: 100, faction: 'pirate', standing: { crown: 5, pirate: 40 } });
  assert.equal(p.profile.faction, 'none');
  assert.deepEqual(p.profile.standing, { crown: 0, pirate: 0 });
  assert.equal(hostile(npc(w, 'pirate'), p.ship, w.t), true);
  // and a side taken since is kept from then on
  p.profile.faction = 'crown';
  initSides(p.profile);
  assert.equal(p.profile.faction, 'crown');
});

test('a side is taken at home for the fee or a letter of marque, and left for nothing', () => {
  const prof = { name: 'A', gold: JOIN_FEE + 50, faction: 'none', inventory: { stash: {}, layout: { stash: [] } } };
  initSides(prof);
  const p = { profile: prof, inside: false }, say = said();
  sideCommand(p, { do: 'join', side: 'crown' }, say);
  assert.equal(prof.faction, 'none', 'not at sea');
  p.inside = true;
  sideCommand(p, { do: 'join', side: 'crown' }, say);
  assert.equal(prof.faction, 'crown');
  assert.equal(prof.gold, 50);
  prof.standing.crown = 60;
  sideCommand(p, { do: 'join', side: 'pirate' }, say);
  assert.equal(prof.faction, 'crown', 'not enough gold to change');
  prof.gold = JOIN_FEE;
  sideCommand(p, { do: 'join', side: 'pirate' }, say);
  assert.equal(prof.faction, 'pirate');
  assert.equal(prof.standing.crown, 0, 'standing with the side she left is gone');
  sideCommand(p, { do: 'leave' }, say);
  assert.equal(prof.faction, 'none');
  assert.equal(prof.gold, 0);
});

test('on a voyage the navy and forts let a Crown privateer alone until she attacks the Crown or its trade', () => {
  const w = voyage();
  const p = w.join({ name: 'C', gold: 0, faction: 'crown', sides: sides() });
  assert.equal(p.ship.faction, 'crown');
  const navy = npc(w, 'garrison'), trader = npc(w, 'trade'), raider = npc(w, 'pirate');
  assert.equal(hostile(navy, p.ship, w.t), false);
  assert.equal(hostile(raider, p.ship, w.t), true);
  assert.equal(friendly(p.ship, navy), true);
  w.struck(trader, { from: p.ship });
  assert.equal(hostile(navy, p.ship, w.t), true, 'an outlaw now');
  w.t += 3000;
  assert.equal(hostile(navy, p.ship, w.t), true, 'for the rest of the voyage');
});

test('one of the Brethren is let alone by the raiders, fired on by the navy, and paid more for plunder at home', () => {
  const w = voyage();
  const p = w.join({ name: 'B', gold: 0, faction: 'pirate', sides: sides() });
  w.replaceShip(p, { cls: 'sloop', battery: 'light', upgrades: [] });     // no beginner boat, which the garrison spares (tests/garrison.test.js)
  assert.equal(hostile(npc(w, 'pirate'), p.ship, w.t), false);
  assert.equal(hostile(npc(w, 'garrison'), p.ship, w.t), true);
  const plain = sellPrice('pearls', {}, undefined, 'none'), theirs = sellPrice('pearls', {}, undefined, 'pirate');
  assert.ok(theirs > plain, `${theirs} > ${plain}`);
});

test('sinking moves standing at once, and the crimes are reported only when she gets home', () => {
  const w = voyage();
  const p = w.join({ name: 'U', gold: 0, sides: sides() });
  const trader = npc(w, 'trade');
  trader.lastHit = { by: p.ship.id, t: w.t };
  w.onSinking(trader);
  assert.deepEqual(p.profile.standing, { crown: -3, pirate: 3 });
  assert.equal(p.profile.sides.notoriety, 0, 'not yet');
  w.finish(p, 'escaped');
  assert.ok(p.profile.sides.notoriety > 0);
  assert.equal(p.voyage.done.sides.length, 1);
});

test('notoriety: a point for each voyage she gets home from with a crime, nothing for a quiet one or a sinking', () => {
  assert.deepEqual(TIERS.map((t) => t.at), [0, 10, 40, 100], 'Most Wanted is a hundred voyages at the least');
  const prof = { name: 'X', sides: sides({ notoriety: 40 }) };
  initSides(prof);
  const r = bankNotoriety({ profile: prof, voyage: { crimes: 9 } }, 'escaped');
  assert.equal(prof.sides.notoriety, 41, 'one point however many crimes');
  assert.equal(r.change, 1);
  bankNotoriety({ profile: prof, voyage: { crimes: 3 } }, 'sunk');
  assert.equal(prof.sides.notoriety, 41, 'sunk: her crimes go down with her, and nothing more');
  bankNotoriety({ profile: prof, voyage: {} }, 'escaped');
  assert.equal(prof.sides.notoriety, 41, 'a quiet voyage changes nothing');
  prof.sides.notoriety = NOTORIETY.max;
  bankNotoriety({ profile: prof, voyage: { crimes: 1 } }, 'escaped');
  assert.equal(prof.sides.notoriety, NOTORIETY.max);
  // a save from the day it was counted another way starts again from nothing
  const old = { name: 'O', sides: { v: 1, notoriety: 62.4, season: { id: seasonOf(), crown: 0, pirate: 0 }, honors: [], claims: {}, log: [], pause: 2 } };
  initSides(old);
  assert.equal(old.sides.notoriety, 0);
  assert.equal(old.sides.pause, undefined);
});

test('a notorious captain is warned, then hunted by warships that come for her alone', () => {
  const w = voyage();
  const p = w.join({ name: 'W', gold: 0, sides: sides({ notoriety: 60 }) });
  assert.equal(p.voyage.hunt.n, tierOf(60).hunters);
  // nobody else at sea to sink her first, and her hunters due in a little over a minute
  for (const [id, o] of w.ships) if (o !== p.ship) w.ships.delete(id);
  p.voyage.hunt.at = w.t + 70;
  for (let i = 0; i < 30 * 75; i++) w.tick();
  const toasts = w.drain().filter((e) => e.t === 'toast' && e.to === p.id).map((e) => e.text);
  assert.ok(toasts.some((t) => /has sent .* after you/.test(t)), toasts.join(' | '));
  const hunters = [...w.ships.values()].filter((s) => s.ai?.hunter);
  assert.equal(hunters.length, tierOf(60).hunters);
  assert.ok(hunters.every((h) => h.ai.quarry === p.ship.id && !h.ai.extra === false));
  // she gets out: they stand down to patrol
  w.finish(p, 'escaped');
  for (let i = 0; i < 40; i++) w.tick();
  assert.ok(hunters.every((h) => h.sinking || h.ai.quarry === null));
});

test('a quiet captain is not hunted', () => {
  const w = voyage();
  const p = w.join({ name: 'Q', gold: 0, sides: sides({ notoriety: TIERS[1].at - 1 }) });
  assert.equal(p.voyage.hunt, undefined);
});

test('the bounty: paid in coin to the captain who sinks a wanted one, by side, once a day, never between captains who set out together', () => {
  const now = Date.now();
  const victim = { profile: { uid: 'v', name: 'V', faction: 'pirate', sides: sides({ notoriety: 60 }) }, voyage: {} };
  const crown = { profile: { uid: 'c', name: 'C', faction: 'crown', sides: sides() }, voyage: {} };
  initSides(victim.profile); initSides(crown.profile);
  assert.equal(bountyOf(victim.profile), TIERS[2].bounty);
  const c = claimBounty(crown, victim, now);
  assert.equal(c.gold, TIERS[2].bounty);
  assert.equal(victim.profile.sides.notoriety, 60 - NOTORIETY.claimed);
  assert.equal(bountyOf(victim.profile), TIERS[2].bounty, 'still Wanted');
  assert.equal(claimBounty(crown, victim, now + 1000).gold, 0, 'once a day');
  const unaligned = { profile: { uid: 'u', name: 'U', faction: 'none', sides: sides() }, voyage: {} };
  initSides(unaligned.profile);
  assert.equal(claimBounty(unaligned, victim, now).gold, TIERS[2].bounty / 2);
  assert.equal(victim.profile.sides.notoriety, 60 - 2 * NOTORIETY.claimed);
  const friend = { profile: { uid: 'f', name: 'F', faction: 'crown', sides: sides() }, voyage: { party: 7 } };
  initSides(friend.profile);
  victim.voyage.party = 7;
  assert.equal(claimBounty(friend, victim, now).gold, 0);
});

test('on a voyage, sinking a wanted captain puts her bounty in the hold as coin', () => {
  const w = voyage();
  const v = w.join({ name: 'Wanted', gold: 0, faction: 'pirate', sides: sides({ notoriety: 100 }) });
  const k = w.join({ name: 'Hunter', gold: 0, faction: 'crown', sides: sides() });
  assert.equal(v.ship.bounty, TIERS[3].bounty);
  v.ship.lastHit = { by: k.ship.id, t: w.t };
  w.onSinking(v.ship);
  assert.equal(k.profile.inventory.cargo.coin, Math.ceil(TIERS[3].bounty / 100));
  assert.equal(k.profile.gold, 0, 'not paid till she gets home with it');
});

test('titles come with standing on her own side, and she may show any she has earned', () => {
  const prof = { name: 'T', faction: 'pirate', standing: { crown: 0, pirate: 160 }, sides: sides() };
  initSides(prof);
  assert.deepEqual(titlesOf(prof), ['Sea Rover', 'Buccaneer', 'Sea Wolf']);
  assert.equal(titleOf(prof), 'Sea Wolf');
  assert.equal(nextTitle(prof).name, 'Terror of the Main');
  const p = { profile: prof, inside: true }, say = said();
  sideCommand(p, { do: 'title', title: 'Buccaneer' }, say);
  assert.equal(titleOf(prof), 'Buccaneer');
  sideCommand(p, { do: 'title', title: 'Commodore' }, say);
  assert.equal(titleOf(prof), 'Buccaneer', 'not one she has not earned');
});

test('the Tally ranks sworn captains with accounts by this season’s standing, and keeps private things private', () => {
  const season = seasonOf();
  const mk = (uid, name, faction, crown, pirate, extra = {}) => ({ uid, name, faction, standing: { crown, pirate }, sides: sides({ season: { id: season, crown, pirate }, ...extra }) });
  const profiles = {
    t1: mk('a', 'Anne', 'crown', 80, 0), t2: mk('b', 'Bart', 'crown', 120, 0), t3: mk('c', 'Cora', 'pirate', 0, 50),
    t4: mk('d', 'Dent', 'crown', 500, 0, { debug: true }), t5: mk('e', 'Eve', 'crown', 300, 0), t6: mk('f', 'Shit Head', 'crown', 400, 0),
    t7: mk('g', 'Gil', 'none', 90, 90, { notoriety: 70 }), t8: mk('h', 'Hal', 'crown', 60, 0, { hideWeb: true }),
  };
  const owns = (t) => t !== 't5';     // Eve is a guest
  const full = buildTally(profiles, { owns });
  assert.deepEqual(full.crown.map((r) => r.name), ['Bart', 'Anne', 'Hal']);
  assert.deepEqual(full.pirate.map((r) => r.name), ['Cora']);
  assert.deepEqual(full.wanted.map((r) => r.name), ['Gil']);
  const pub = publicTally(full);
  assert.deepEqual(pub.crown.map((r) => r.name), ['Bart', 'Anne'], 'Hal keeps off the public page');
  assert.equal(JSON.stringify(pub).includes('"uid"'), false);
  const board = boardFor(full, 'h');
  assert.ok(board.crown.top.some((r) => r.name === 'Hal' && r.me), 'but sees his own place in the cove');
  assert.equal(cleanName('Sh1t'), true, 'a small list, not a wall');
  assert.equal(cleanName('ShitHead'), false);
});

test('at a season’s end the top captain of each roll is crowned, and gets the title when next loaded', () => {
  const last = seasonOf(SEASON_START + SEASON_DAYS * 864e5 * 1.5);    // season 2
  const prof = { uid: 'a', name: 'Anne', faction: 'crown', standing: { crown: 90, pirate: 0 }, sides: sides({ season: { id: last - 1, crown: 90, pirate: 0 } }) };
  const c = crownSeasons({ t: prof }, { now: SEASON_START + SEASON_DAYS * 864e5 * 1.5, last: 0 });
  assert.deepEqual(c.honors.map((h) => h.title), [SEASON_TITLES.crown]);
  const pending = { a: c.honors };
  assert.equal(giveHonors(prof, pending), true);
  assert.ok(titlesOf(prof).includes(SEASON_TITLES.crown));
  assert.equal(giveHonors(prof, pending), false, 'once');
});

test('a captain who gives a debug order is marked, and so never ranked', () => {
  const w = voyage();
  const p = w.join({ name: 'D', gold: 0, sides: sides() });
  w.command(p.id, { c: 'debugAmmo' });
  assert.equal(p.profile.sides.debug, true);
  assert.equal(LETTER, 'letter_marque');
});

test("a side's panel puts Leave at its foot, well away from where Join was", () => {
  const sd = { faction: 'none', standing: { crown: 0, pirate: 0 }, notoriety: 0, honors: [] };
  const out = sidePanel('crown', { gold: 500, sides: sd, inventory: { stash: {} } });
  assert.ok(out.includes('"join"') && !out.includes('"leave"'));
  const joined = sidePanel('crown', { gold: 200, sides: { ...sd, faction: 'crown' }, inventory: { stash: {} } });
  assert.ok(!joined.includes('"join"'));
  // the leave button is the panel's last thing, after the standing and notoriety blocks
  assert.match(joined, /<h3>Leave the Crown<\/h3>[^]*data-side='\{"do":"leave"\}'[^<]*<\/button><\/div>$/);
  assert.ok(joined.indexOf('Leave the Crown') > joined.indexOf('How wanted you are'));
});
