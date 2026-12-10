/**
 * Who sails for whom, and who will fire on whom.
 *
 * Two sides contest the Caribbean, and players choose between them:
 *   - crown:  the Crown's navy, governors and privateers holding letters of marque
 *   - pirate: the Brethren of the Coast, who answer to no flag
 * Besides them sail:
 *   - trade:  merchantmen, who belong to no side and fight only when attacked
 *   - garrison: on a voyage (src/sim/voyage.js), the warships of whoever holds
 *             those waters, who fire on any captain's ship and on pirates
 *   - none:   captains who have not yet chosen a side
 *
 * Each port leans one way or the other (`control`, -100 all pirate .. +100 all
 * Crown). Every player's choices move it: where they sell their plunder, what
 * they spend on the garrison or the taverns, whom they sink nearby. A port that
 * swings far enough changes hands, and its fort turns its guns on the other side.
 */

export const FACTIONS = {
  crown: { name: 'The Crown', short: 'Crown', color: '#e05a4a' },
  pirate: { name: 'Brethren of the Coast', short: 'Pirate', color: '#f3e9cf' },
  trade: { name: 'Merchant', short: 'Merchant', color: '#8fc3e0' },
  none: { name: 'Unaligned', short: 'Unaligned', color: '#e8b84a' },
  garrison: { name: 'Garrison', short: 'Garrison', color: '#b9b2a2' },
};

export const HOLD = 25;            // a port changes hands once its control passes this either way

/** Who holds a port: 'crown', 'pirate' or 'neutral'. */
export function portOwner(control) {
  return control >= HOLD ? 'crown' : control <= -HOLD ? 'pirate' : 'neutral';
}

/** A Crown captain caught at piracy is an outlaw for a while: the Crown's ships and forts treat her as a pirate. */
export const isOutlaw = (ship, t) => ship.outlawUntil > t;

/** Will a ship of a's side open fire on b unprovoked? */
export function hostile(a, b, t) {
  if (a === b || b.sinking) return false;
  if (a.faction === 'garrison') return !!b.owner || !!b.prizeOf || b.faction === 'pirate';
  if (a.faction === 'crown') return b.faction === 'pirate' || isOutlaw(b, t);
  if (a.faction === 'pirate') return b.faction !== 'pirate' && b.faction !== 'garrison';
  return false;
}

/** Will the fort of a port held by `owner` fire on this ship? */
export function fortHostile(owner, ship, t) {
  if (ship.sinking) return false;
  if (owner === 'crown') return ship.faction === 'pirate' || isOutlaw(ship, t);
  if (owner === 'pirate') return ship.faction === 'crown';
  return false;
}

/** Can a ship of this side put in at a port held by `owner`? */
export const welcome = (owner, faction, outlaw) =>
  owner === 'neutral' || (owner === 'crown' ? faction !== 'pirate' && !outlaw : faction !== 'crown');
