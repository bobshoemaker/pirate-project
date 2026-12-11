/**
 * Where a shot strikes and what it does there.
 *
 * Every hit is rolled, not fixed. Whether the ball goes through the side or
 * glances off, how many splinters fly, and whether it finds something that
 * matters (a gun, the rudder, the pumps, a mast, an anchor, the powder) all
 * depend on:
 *   - the kind of shot (round, chain, grape)
 *   - how far it has flown (it loses its punch with range)
 *   - where on the ship it lands (waterline, side, bulwark, bow, stern, rig)
 *   - which way it was going: a ball that comes in through the stern and runs
 *     the length of the gun deck (a raking shot) does far more harm than one
 *     that strikes the side square on.
 *
 * These are pure functions over a ship-like object and a random source, so the
 * odds can be checked without the game running (see tools/odds.mjs).
 */

export const AMMO = {
  round: {
    name: 'Round shot', speed: 180, vz: [15, 21], n: 1, spread: 10, r: 1.2,
    pen: 0.95,          // chance it goes through the side, square on at point-blank range
    hull: 5,            // hull points when it goes through (a glancing ball does a third)
    leak: 0.55,         // water a second through a hole at the waterline (a seventh higher up)
    splinters: 0.7,     // mean hands lost to splinters when it comes through square on
    sweep: 0.15,        // mean hands cut down by a ball skimming across the deck
    rig: 4,             // canvas and rigging points when it passes through a mast's sails
    mast: [30, 50],     // mast points when it strikes the mast itself
    aloft: 0.15,        // mean hands aloft brought down with it
    crit: { gun: 0.2, rudder: 0.3, pumps: 0.1, fire: 0.012, anchor: 0.08, yard: 0.05 },
  },
  chain: {
    name: 'Chain shot', speed: 150, vz: [33, 40], n: 1, spread: 14, r: 1.5,
    pen: 0.35, hull: 1.2, leak: 0.08, splinters: 0.3, sweep: 0.3,
    rig: 11, mast: [14, 24], aloft: 0.35,
    crit: { gun: 0.05, rudder: 0.12, pumps: 0.05, fire: 0.005, anchor: 0.06, yard: 0.14 },
  },
  grape: {
    name: 'Grapeshot', speed: 155, vz: [15, 21], n: 4, spread: 34, r: 0.7,
    pen: 0.1, hull: 0.4, leak: 0.02, splinters: 0.1, sweep: 0.55,
    rig: 1, mast: [1, 3], aloft: 0.3,
    crit: { gun: 0, rudder: 0.03, pumps: 0, fire: 0.006, anchor: 0, yard: 0 },
  },
};
export const AMMO_ORDER = ['round', 'chain', 'grape'];
// the share of the table's hull damage, and of its leaking, a hit does: fights last a minute or more,
// with time to manoeuvre, cripple or run, rather than ending as soon as the first holes flood her
export const HULL_HARM = 0.4, LEAK_HARM = 0.3;

export const MASTS = ['fore', 'main', 'mizzen'];
/** Which mast carries each part of the rig, when the art does not say (rig.mast). */
export const MAST_OF = { fore: 'fore', main: 'main', mizzen: 'mizzen', spanker: 'mizzen', pennant: 'main' };
const mastOf = (rig) => rig.mast || MAST_OF[rig.part];
/** A stat from the ship's loadout (see ships.js), 1 if she has none. */
const S = (ship, k, d = 1) => ship.stats?.[k] ?? d;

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
 * Lose up to n hands; returns how many. With a surgeon aboard some of them
 * are only wounded, and come back to duty later (ship.wounded).
 */
export function loseCrew(ship, n, rng = Math.random) {
  n = Math.min(n, ship.crew);
  ship.crew -= n;
  const surgeon = S(ship, 'surgeon', 0);
  if (surgeon > 0) for (let i = 0; i < n; i++) if (rng() < surgeon) ship.wounded = (ship.wounded || 0) + 1;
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
  const facing = kRake0 * (end === 'stern' ? 1.3 : 0.95) + (1 - kRake0) * (1 - 0.45 * rake);
  const pen = rng() < clamp(ammo.pen * e * facing * S(ship, 'pen'), 0, 0.98);
  const waterline = hit.z < 4.5;
  const upper = hit.z > hit.top - 2.5;              // the bulwark: splinters fly across the deck
  const side = hit.ac > 0 ? 1 : -1;
  out.pen = pen;
  out.raking = kRake0 > 0.5 && pen;

  // hull is kept as a share of her strength, so a small ship loses more of it to each ball
  const scale = ship.hullScale ?? 1;
  ship.hull = Math.max(0, ship.hull - HULL_HARM * ammo.hull * power * scale * S(ship, 'armor') * (pen ? 1 : 0.3) * (0.7 + 0.6 * rng()) * (end === 'stern' ? 1.2 : 1));
  if (pen) {
    // and her hold fills faster from the same hole
    const leak = LEAK_HARM * (waterline ? ammo.leak : ammo.leak * 0.15) * (0.6 + 0.8 * rng()) * Math.sqrt(scale) * S(ship, 'leak');
    ship.leak += leak;
    if (waterline && leak > 0.3) out.events.push({ text: 'Holed below the waterline' });
  } else if (ammo.pen > 0.3) {
    out.events.push({ text: 'Glanced off' });
  }

  let mean = pen ? ammo.splinters * e * (1 + 3 * kRake) * (upper ? 1.3 : 1) : ammo.splinters * 0.15;
  // over the bulwark, or in through the stern windows and down the deck, grape scythes the gun crews
  mean += ammo.sweep * e * (upper ? 1 : 0.3) * (1 + 3 * kRake);
  out.killed += loseCrew(ship, poisson(mean * crowd(ship), rng), rng);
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
    if (u < -22 && ship.rudderHp > 0 && rng() < c.rudder * (end === 'stern' ? 2 : 0.6)) {
      ship.rudderHp = Math.max(0, ship.rudderHp - (35 + 25 * rng()));
      out.events.push({ text: ship.rudderHp <= 0 ? 'Rudder shot away!' : 'Rudder damaged', big: ship.rudderHp <= 0 });
    }
    if (waterline && Math.abs(u) < 12 && ship.pumpsHp > 0 && rng() < c.pumps * S(ship, 'pumpCrit')) {
      ship.pumpsHp = Math.max(0, ship.pumpsHp - (40 + 30 * rng()));
      out.events.push({ text: 'Pumps smashed' });
    }
    // burning wadding from close range; with sand and buckets standing by, few catch
    if (rng() < c.fire * (hit.dist < 60 ? 2 : 1) * S(ship, 'fireStart') * (ship.dousedLeft > 0 ? 0.25 : 1)) {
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
  out.killed += loseCrew(ship, poisson(ammo.aloft * crowd(ship), rng), rng);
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
  return loseCrew(ship, poisson(2, rng), rng);
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
