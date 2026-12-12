import { effectiveReduction } from './sim/performance.js';
/** Ammo targets hull, canvas and crew differently. Hull penetration subtracts armor
 * percentage points; component damage and critical effects remain location-sensitive. */
export const AMMO = {
  round: {
    name: 'Round shot', speed: 180, vz: [15, 21], n: 1, spread: 10, r: 1.2,
    pen: 0.10,          // removes ten percentage points of hull damage reduction
    hull: 5,            // hull damage before gun power, distance and armor
    splinters: 0.7,     // mean hands lost to splinters when it comes through square on
    sweep: 0.15,        // mean hands cut down by a ball skimming across the deck
    rig: 4,             // canvas and rigging points when it passes through a mast's sails
    mast: [30, 50],     // mast points when it strikes the mast itself
    aloft: 0.15,        // mean hands aloft brought down with it
    crit: { gun: 0.2, fire: 0.012, anchor: 0.08, yard: 0.05 },
  },
  chain: {
    name: 'Chain shot', speed: 150, vz: [33, 40], n: 1, spread: 14, r: 1.5,
    pen: 0.02, hull: 1.2, splinters: 0.3, sweep: 0.3,
    rig: 11, mast: [14, 24], aloft: 0.35,
    crit: { gun: 0.05, fire: 0.005, anchor: 0.06, yard: 0.14 },
  },
  grape: {
    name: 'Grapeshot', speed: 155, vz: [15, 21], n: 4, spread: 34, r: 0.7,
    pen: 0, hull: 0.4, splinters: 0.1, sweep: 0.55,
    rig: 1, mast: [1, 3], aloft: 0.3,
    crit: { gun: 0, fire: 0.006, anchor: 0, yard: 0 },
  },
};
export const AMMO_ORDER = ['round', 'chain', 'grape'];
// Hull tuning leaves time to maneuver, disable, board or retreat.
export const HULL_HARM = 0.4;

export const MASTS = ['fore', 'main', 'mizzen'];
/** Which mast carries each part of the rig, when the art does not say (rig.mast). */
export const MAST_OF = { fore: 'fore', main: 'main', mizzen: 'mizzen', spanker: 'mizzen', pennant: 'main' };
const mastOf = (rig) => rig.mast || MAST_OF[rig.part];
/** A stat from the ship's loadout (see ships.js), 1 if she has none. */
const S = (ship, k, d = 1) => ship.stats?.[k] ?? d;
/** The share of the hands hurt who are only wounded, surgeon or no (a surgeon adds a share of its own: loseCrew). */
export const WOUND_SHARE = 0.2;
/** How often a fire takes on a deck wetted by fire buckets (douseLeft: STORE_USE in src/sim/ship.js), against a dry one. */
export const WET_DECK = 0.5;
export const wetDeck = (ship) => (ship.douseLeft > 0 ? WET_DECK : 1);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * How much punch a ball has left after flying `dist` art px: full up close,
 * about half at long range. falloff > 1 loses it faster (carronades), < 1
 * keeps it longer (long guns).
 */
export function energy(dist, falloff = 1) { return clamp(1.15 - dist * falloff / 260, 0.4 / Math.sqrt(falloff), 1); }

/** A count of rare events with mean `mean` (Knuth's method; the means here are small). */
export function poisson(mean, rng = Math.random) {
  if (mean <= 0) return 0;
  const L = Math.exp(-mean);
  let k = 0, p = 1;
  do { k++; p *= rng(); } while (p > L);
  return k - 1;
}

/**
 * How thickly her people crowd the deck, against a full frigate's (1): a small
 * crew, or one thinned out by the fight, offers fewer targets to grape and
 * splinters. Ships without a deck size count as a frigate.
 */
export function crowd(ship) {
  return clamp(Math.sqrt(ship.crew / (ship.deckHands || 60)), 0.3, 1.3);
}

/** Side names: ships here count +1 as the port side (left, facing forward). */
export const sideName = (side) => (side < 0 ? 'starboard' : 'port');

/**
 * Lose up to n hands; returns how many. Some of them are only wounded (ship.wounded): WOUND_SHARE of them in any
 * ship, and more with a surgeon aboard. They lie below, out of the fight, till a surgeon sends them back to their
 * guns, a surgeon's chest is opened (src/sim/inventory.js) or she makes port.
 */
export function loseCrew(ship, n, rng = Math.random) {
  n = Math.min(n, ship.crew);
  ship.crew -= n;
  const share = Math.min(0.95, WOUND_SHARE + S(ship, 'surgeon', 0));
  for (let i = 0; i < n; i++) if (rng() < share) ship.wounded = (ship.wounded || 0) + 1;
  return n;
}

/**
 * A ball has struck the hull.
 * hit: { al, ac, z, top, dist, dirAl } where al/ac are along/across the ship
 * (art px from its centre), z the ball's height, top the height of the
 * bulwark there, dist how far it has flown, and dirAl the forward component
 * of its direction of travel (-1..1, +1 running from stern to bow).
 * Optional: u, al rescaled to a 62 px hull (so the zones below fit any
 * class); power and falloff, from the firing ship's guns.
 * Returns { killed, events: [{ text, big }] }.
 */
export function resolveHull(ship, ammo, hit, rng = Math.random) {
  const out = { killed: 0, events: [], pen: false, raking: false };
  const power = hit.power ?? 1;
  const e = energy(hit.dist, hit.falloff ?? 1) * power;
  const u = hit.u ?? hit.al;                        // where along her, as if she were 62 px long
  const rake = Math.abs(hit.dirAl);
  // a raking ball comes in through one end and runs down the length of her
  const end = u < -20 && hit.dirAl > 0 ? 'stern' : u > 20 && hit.dirAl < 0 ? 'bow' : null;
  const kRake0 = end ? smoothstep(0.5, 0.85, rake) : 0;
  const kRake = kRake0 * (end === 'stern' ? S(ship, 'rakeResist') : 1);   // a reinforced stern
  // the stern is all glass and thin planking; the bow is stout; an oblique hit on the side may glance off
  const reduction = effectiveReduction(1 - S(ship, 'armor'), ammo.pen);
  const pen = true; // No random penetration gate: every hit deals predictable hull damage.
  const waterline = hit.z < 4.5;
  const upper = hit.z > hit.top - 2.5;              // the bulwark: splinters fly across the deck
  const side = hit.ac > 0 ? 1 : -1;
  out.pen = pen;
  out.raking = kRake0 > 0.5 && pen;

  // hull is kept as a share of her strength, so a small ship loses more of it to each ball
  const scale = ship.hullScale ?? 1;
  ship.hull = Math.max(0, ship.hull - HULL_HARM * ammo.hull * e * scale * (1 - reduction) * (1 + 0.2 * kRake));

  let mean = pen ? ammo.splinters * e * (1 + 3 * kRake) * (upper ? 1.3 : 1) : ammo.splinters * 0.15;
  // over the bulwark, or in through the stern windows and down the deck, grape scythes the gun crews
  mean += ammo.sweep * e * (upper ? 1 : 0.3) * (1 + 3 * kRake);
  out.killed += loseCrew(ship, poisson(mean * 0.35 * crowd(ship), rng), rng);
  if (out.raking) out.events.push({ text: end === 'stern' ? 'Raked from astern!' : 'Raked through the bow!', big: true });

  if (pen) {
    const c = ammo.crit;
    if (!waterline && rng() < c.gun * (1 + 0.5 * kRake)) {
      // a raking ball can take a gun on either side, and more than one
      const n = kRake > 0.5 && rng() < 0.25 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const s = kRake > 0.5 ? (rng() < 0.5 ? -1 : 1) : side;
        if (dismount(ship, s, hit.al)) out.events.push({ text: 'Gun dismounted' });
      }
    }
    // burning wadding from close range; red-hot shot (a shot furnace) far more often
    if (rng() < c.fire * (hit.dist < 60 ? 2 : 1) * (hit.heated ?? 1) * S(ship, 'fireStart') * wetDeck(ship)) {
      if (ship.fire <= 0) out.events.push({ text: 'Fire!', big: true });
      ship.fire = Math.min(0.99, Math.max(ship.fire, 0) + 0.2);
    }
  }
  // the bow: a ball can carry away the anchor hanging at the cathead
  if (u > 18 && !waterline && ship.anchors && rng() < ammo.crit.anchor) {
    const name = sideName(side);
    const a = ship.anchors[name];
    if (a && !a.lost && ship.bower !== name) {
      a.lost = true;
      out.events.push({ text: `${name === 'starboard' ? 'Starboard' : 'Port'} anchor shot away` });
    }
  }
  return out;
}

/** Knock the gun on `side` nearest `al` off its carriage. */
export function dismount(ship, side, al) {
  const row = ship.gunsUp[side];
  let best = -1, bd = Infinity;
  ship.guns.forEach((g, i) => {
    if (row[i] && Math.abs(g - al) < bd) { bd = Math.abs(g - al); best = i; }
  });
  if (best < 0) return false;
  row[best] = false;
  return true;
}

/**
 * A ball has gone through a mast's canvas and rigging.
 * hit: { al, ac, z, dist } as for the hull. Returns { killed, events, felled }.
 */
export function resolveRig(ship, rig, ammo, hit, rng = Math.random) {
  const out = { killed: 0, events: [], felled: null };
  const power = hit.power ?? 1;
  const e = energy(hit.dist, hit.falloff ?? 1);
  const mast = mastOf(rig);
  // close to the mast's axis it strikes the mast, its top or its yard's slings
  const near = Math.hypot(hit.al - rig.along, hit.ac);
  if (mast && near < 3) {
    const lo = ammo.mast[0], hi = ammo.mast[1];
    ship.masts[mast] -= (lo + (hi - lo) * rng()) * e * power * S(ship, 'mastDamage');
    if (ammo.mast[1] > 5) out.events.push({ text: `${cap(mast)}mast hit` });
  } else {
    rig.hp = Math.max(0, rig.hp - ammo.rig * (0.6 + 0.8 * rng()) * (0.5 + 0.5 * e) * power * S(ship, 'rigDamage'));
    // shrouds and stays parted: once most of them are gone the mast has little to hold it up
    if (mast) ship.masts[mast] -= ammo.rig * (rig.hp < 40 ? 0.3 : 0.08) * (rig.kind === 'square' ? 1 : 0.5) * S(ship, 'mastDamage');
    if (rng() < ammo.crit.yard * S(ship, 'yardCrit') && rig.kind === 'square' && rig.hp > 0) {
      rig.hp = Math.max(0, rig.hp - 25);
      out.events.push({ text: `${cap(rig.part)} yard shot away` });
    }
  }
  out.killed += loseCrew(ship, poisson(ammo.aloft * 0.35 * crowd(ship), rng), rng);
  if (mast && ship.masts[mast] <= 0 && !ship.felled[mast]) {
    out.felled = mast;
    out.killed += fell(ship, mast, hit.ac > 0 ? -1 : 1, rng);
    out.events.push({ text: `${cap(mast)}mast gone by the board!`, big: true });
  }
  return out;
}

/** A mast goes over the side, taking its yards, sails and anyone aloft with it. */
export function fell(ship, mast, side, rng = Math.random) {
  ship.masts[mast] = 0;
  ship.felled[mast] = true;
  for (const r of ship.rigs) if (mastOf(r) === mast) { r.hp = 0; r.felled = true; }
  // it hangs alongside by its rigging and drags her round until the crew cuts it free
  ship.wreck = { side, t: 0, mast };
  return loseCrew(ship, poisson(0.5, rng), rng);
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
