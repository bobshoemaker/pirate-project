import test from 'node:test';
import assert from 'node:assert/strict';
import { shipCard } from '../src/client/shipcard.js';
import { boardHull } from '../src/sim/boarding.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const me = { x: 0, y: 0, speed: 0 };
const ship = (o = {}) => ({ cls: 'brig', faction: 'trade', x: 100, y: 0, hull: 100, crew: 30, crewMax: 40, fire: 0, ...o });
const card = (o = {}, profile = {}, extra = {}) => shipCard({ id: 7, ship: ship(o), name: 'Good Hope', player: false, me, profile, esc, ...extra });

test('any ship clicked: who she is, her hull and hands, and what it would take to board her', () => {
  const { html } = card();
  assert.match(html, /Good Hope/); assert.match(html, /Brig · Merchant/); assert.match(html, /Hull 100% · 30 of 40 hands · alongside/);
  assert.match(html, new RegExp(`Batter her below ${boardHull(me)}% to board her`));
  assert.doesNotMatch(html, /data-board/, 'no board button for a ship the server does not offer');
  assert.match(card({ hull: 30 }).html, /Run alongside her/);
  assert.match(card({}, {}, { player: true }).html, /cannot be boarded/);
});

test('a ship that has struck: her hold opens alongside, and the server\'s boarding target has a Board button', () => {
  const far = card({ struck: true, hull: 40 });
  assert.match(far.html, /struck her colors/); assert.match(far.html, /Come alongside her and heave to/);
  const near = card({ struck: true, hull: 40 }, { nearbyLoot: [{ id: -7, ship: true }], target: { id: 7, ours: 30, theirs: 12, odds: 2.5, loot: 900, block: null } });
  assert.match(near.html, /data-hold="-7"/); assert.match(near.html, /data-board>Board her \(T\)/); assert.match(near.html, /good odds/);
  const blocked = card({ hull: 40 }, { target: { id: 7, ours: 3, theirs: 12, odds: 0.2, loot: 900, block: 'Too few hands to board' } });
  assert.match(blocked.html, /data-board disabled>Too few hands to board/);
});

test('our prize: her guard and prisoners, and orders for her; scuttling is asked twice', () => {
  const prize = { id: 7, guard: 2, prisoners: 5, unrest: 0, value: 1200 };
  const near = card({ prize: true, faction: 'pirate' }, { prizes: [prize] });
  assert.match(near.html, /Your prize, following you/); assert.match(near.html, /Guard 2 · prisoners 5 \(60 in ransom/);
  assert.match(near.html, /"act":"guard"/); assert.match(near.html, /"act":"release"/); assert.match(near.html, /data-confirm="7"/);
  assert.match(card({ prize: true }, { prizes: [prize] }, { confirm: 7 }).html, /"act":"scuttle"[^>]*>Really scuttle her\?/);
  const far = shipCard({ id: 7, ship: ship({ prize: true, x: 2000 }), name: 'Good Hope', me, profile: { prizes: [prize] }, esc });
  assert.match(far.html, /disabled>Close her to send men/);
  assert.match(card({ sinking: true }).html, /Going down/);
  assert.doesNotMatch(card({ sinking: true }).html, /<button (?!class="close")/, 'nothing to do with a ship going down');
});
