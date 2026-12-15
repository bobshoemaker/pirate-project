import { WET_DECK } from '../damage.js';
import { computeStats } from '../ships.js';
import { CONSUMABLES, COOLDOWNS, cooldownOf, useBlocked } from '../sim/inventory.js';
import { STORE_USE } from '../sim/ship.js';

const percent = n => Math.round(100 * n) + '%';
const bonus = multiplier => '+' + percent(multiplier - 1);
const seconds = n => n + 's';

// Read the kit strength and stimulant duration from their effects on isolated
// starting values. Never apply a consumable to the player's live snapshot.
function sample(id) {
  const state = { hull: 0 };
  CONSUMABLES[id].apply(state);
  return state;
}
const kits = { repair: sample('repair').hull, repair_large: sample('repair_large').hull };
const { douse, canvas, grog, smoke, tallow, keg } = STORE_USE;
const buffs = {
  boost: ['+25% sailing speed', 'boostLeft', sample('boost').boostLeft],
  grog: [bonus(grog.reload) + ' reload rate · ' + bonus(grog.board) + ' boarding strength', 'grogLeft', grog.time],
  smoke_pots: ['Smoke reduces enemy accuracy against you', 'smokeLeft', smoke.time],
  tallow: [bonus(tallow.speed) + ' speed · ' + bonus(tallow.accel) + ' acceleration', 'tallowLeft', tallow.time],
};

/** One effect, its relevant numbers and the same use restriction as the game. */
export function usePreview(id, ship, home) {
  if (!Object.hasOwn(CONSUMABLES, id)) return null;
  const rows = [];
  let effect;
  if (kits[id]) {
    const strength = kits[id];
    effect = 'Restores ' + strength + '% of maximum hull';
    if (Number.isFinite(ship?.hull) && ship.hull < 100) {
      // Snapshots store hull as a percentage. Round up just like the ship panel.
      const max = ship.stats?.hullMax ?? (ship.loadout && computeStats(ship.loadout, ship.gunsUp?.[0]?.length ?? 0).hullMax);
      const hp = n => max ? Math.ceil(max * Math.max(0, n) / 100) : Math.ceil(n) + '%';
      const after = Math.min(100, ship.hull + strength);
      rows.push(['Hull', hp(ship.hull) + ' → ' + hp(after) + (max ? ' / ' + max : '')]);
      const excess = Math.round((ship.hull + strength - after) * 10) / 10;
      if (excess > 0) rows.push(['Unused healing', excess + '% of max hull']);
    }
  } else if (buffs[id]) {
    const [summary, timer, duration] = buffs[id];
    effect = summary;
    if (id === 'tallow') rows.push(['Speed lost in turns', '−' + percent(1 - tallow.turnLoss)]);
    rows.push(['Duration', seconds(duration) + ' · No refresh']);
    if (ship?.[timer] > 0) rows.push(['Active for', seconds(Math.ceil(ship[timer]))]);
  } else if (id === 'fire_buckets') {
    effect = 'Reduces fire by ' + percent(douse.out) + ' of a full blaze';
    rows.push(['New fire chance', '−' + percent(1 - WET_DECK) + ' for ' + seconds(douse.time)]);
  } else if (id === 'canvas_bolt') {
    effect = 'Repairs ' + canvas + '% of each standing sail';
  } else if (id === 'surgeon_chest') {
    effect = 'Returns wounded crew to duty up to capacity';
    if (ship?.wounded > 0) rows.push(['Crew', ship.crew + ' → ' + Math.min(ship.crewMax, ship.crew + ship.wounded)]);
  } else if (id === 'spare_spar') {
    effect = 'Replaces a fallen mast with a temporary one at 30% sail health';
  } else if (id === 'powder_keg') {
    effect = 'Drops a floating hazard astern. Can damage your own ship.';
    rows.push(['Arms after', seconds(keg.arm)], ['Expires in', seconds(keg.life)]);
  }
  const cooldown = COOLDOWNS[id];
  if (cooldown) {
    const label = kits[id] ? 'Shared kit cooldown' : cooldown.left === 'mendCooldown' ? 'Crew busy' : 'Cooldown';
    rows.push([label, seconds(cooldown.total)]);
    const remaining = cooldownOf(id, ship);
    if (remaining) rows.push(['Cooldown left', seconds(Math.ceil(remaining.left))]);
  }
  const blocked = ship?.sinking ? 'The ship is sinking' : ship ? useBlocked(id, ship, home) : null;
  return { effect, rows, blocked };
}
