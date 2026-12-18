/**
 * Who sails for whom, and who will fire on whom.
 *
 * Two sides contest the Caribbean, and players choose between them:
 *   - crown:  the Crown's navy, governors and privateers holding letters of marque
 *   - pirate: the Brethren of the Coast, who answer to no flag
 * Besides them sail:
 *   - trade:  merchantmen, who belong to no side and fight only when attacked
 *   - garrison: on a voyage (src/sim/voyage.js), the warships and forts that hold those waters for the
 *             Crown: they fire on pirates and on every captain but a Crown privateer who is no outlaw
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

/**
 * A captain in the beginner boat is beneath the garrison's notice: its warships and forts let her alone until she fires
 * on one of them or on a place ashore, or lands a party (World.provoke), and then for the rest of the voyage. A merchant's
 * escort still turns on her if she fires on its charge (src/sim/ai.js escort), and the Crown's hunters still come.
 */
export const spared = (ship) => ship.cls === 'starter' && !!ship.owner && !ship.provoked;

/** Will a ship of a's side open fire on b unprovoked? */
export function hostile(a, b, t) {
  if (a === b || b.sinking) return false;
  // the garrison of a voyage stands for the Crown: it lets a Crown privateer and her prizes alone, unless she is an outlaw,
  // and a beginner boat that has done it no harm
  if (a.faction === 'garrison') return b.faction === 'crown' ? isOutlaw(b, t) : !spared(b) && (!!b.owner || !!b.prizeOf || b.faction === 'pirate');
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

/**
 * Is ship o on my side, for a captain's own aim and warnings (src/main.js)? me: her ship. A Crown privateer's side is the
 * Crown's and its garrison's ships, unless either is an outlaw; one of the Brethren's, her fellow pirates.
 */
export function friendly(me, o) {
  if (!me || !o || o.outlaw || me.outlaw) return false;
  if (me.faction === 'crown') return o.faction === 'crown' || o.faction === 'garrison';
  if (me.faction === 'pirate') return o.faction === 'pirate';
  return false;
}

/** Can a ship of this side put in at a port held by `owner`? */
export const welcome = (owner, faction, outlaw) =>
  owner === 'neutral' || (owner === 'crown' ? faction !== 'pirate' && !outlaw : faction !== 'crown');
