/**
 * Laying a broadside: which side, how far and a little fore or aft. The
 * browser works out the aim from where the captain points; the server takes
 * it (clamped) and fires along it. Both use launch() so the path the captain
 * is shown is the path the balls take, bar each gun's own scatter.
 */
import { GRAVITY, clamp } from './ship.js';

export const MUZZLE_Z = 5.5;                // the height of the gun ports
export const TRAVERSE = 0.22;               // radians a broadside gun can be trained fore or aft
const LOW = 0, HIGH = 1.15;                  // elevation, as vz, from level up to this share over the shot's usual top

/** The guns of a broadside, as her loadout has them. */
export const gunOf = (ship) => ({ power: ship.stats.power, falloff: ship.stats.falloff, speed: ship.stats.ballSpeed, range: ship.stats.range, spread: ship.stats.spread });

/** How far out from the centreline a broadside gun's muzzle stands. */
export const muzzleOff = (ship) => ship.info.beam + 2.3;

/** Time in the air (at a gun speed of 1) for a ball fired up at vz from the ports. */
const airTime = (vz) => (vz + Math.sqrt(vz * vz + 2 * GRAVITY * MUZZLE_Z)) / GRAVITY;

/** The elevation (vz, at a gun speed of 1) that carries this shot `range` art px out from the muzzle. */
export function vzFor(ammo, range) {
  const t = Math.max(0.05, range / ammo.speed);
  return clamp((0.5 * GRAVITY * t * t - MUZZLE_Z) / t, LOW, ammo.vz[1] * HIGH);
}

/** The shortest and longest the shot carries from the muzzle, in still water. */
export const reach = (ammo, ship) => [ammo.speed * airTime(LOW), ammo.speed * airTime(ammo.vz[1] * HIGH)].map(v => v * (ship?.stats.range || 1));

/**
 * The aim that drops this shot on (tx, ty): { side, range, trav }. side +1 is
 * port, -1 starboard (whichever the point is off); range is from the muzzle;
 * trav is how far the guns are trained towards the bow (negative: the stern).
 * The ball keeps the ship's way, so the aim allows for her running on while it flies.
 */
export function aimAt(ship, ammo, tx, ty) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
  const off = muzzleOff(ship);
  let px = tx, py = ty, aim = null;
  for (let i = 0; i < 3; i++) {
    const dx = px - ship.x, dy = py - ship.y;
    const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;
    const side = ac >= 0 ? 1 : -1;
    const trav = clamp(Math.atan2(al, Math.abs(ac)), -TRAVERSE, TRAVERSE);
    const range = Math.max(0, Math.hypot(al, Math.abs(ac) - off));
    aim = { side, range, trav };
    // where it would come down if she lay still: aim short by how far she runs on meanwhile
    const t = airTime(vzFor(ammo, range / ship.stats.range)) / ship.stats.ballSpeed;
    px = tx - fx * ship.speed * t; py = ty - fy * ship.speed * t;
  }
  return aim;
}

/** Make a captain's aim safe to use: a known side, range and training within what the guns can do. */
export function cleanAim(aim, arc = CHASE_ARC) {
  if (aim && (aim.end === 1 || aim.end === -1)) {        // a chase gun's
    const range = Number(aim.range), trav = Number(aim.trav);
    if (!Number.isFinite(range) || !Number.isFinite(trav)) return null;
    return { end: aim.end, range: clamp(range, 0, 2000), trav: clamp(trav, -arc, arc) };
  }
  if (!aim || (aim.side !== 1 && aim.side !== -1)) return null;
  const range = Number(aim.range), trav = Number(aim.trav);
  if (!Number.isFinite(range) || !Number.isFinite(trav)) return null;
  return { side: aim.side, range: clamp(range, 0, 2000), trav: clamp(trav, -TRAVERSE, TRAVERSE) };
}

/**
 * Where a broadside gun's ball starts and how it sets off, before its scatter.
 * along: the gun's place along the hull. aim null: the old way, square out at
 * the shot's usual elevation (the middle of its range).
 */
export function launch(ship, side, along, ammo, aim) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading), rx = -fy, ry = fx;
  const trav = aim ? aim.trav : 0, c = Math.cos(trav), s = Math.sin(trav);
  const dx = rx * side * c + fx * s, dy = ry * side * c + fy * s;     // the way the gun points
  const off = muzzleOff(ship), gs = gunOf(ship).speed;
  const range = ship.stats.range || 1;
  const vz = aim ? vzFor(ammo, aim.range / range) : (ammo.vz[0] + ammo.vz[1]) / 2;
  return {
    x: ship.x + fx * along + rx * side * off, y: ship.y + fy * along + ry * side * off, z: MUZZLE_Z,
    dx, dy, out: ammo.speed * gs * range, vz: vz * gs, g: GRAVITY * gs * gs,
    vx: fx * ship.speed + dx * ammo.speed * gs * range, vy: fy * ship.speed + dy * ammo.speed * gs * range,
  };
}

/**
 * The chase guns (an upgrade): a long gun in the bow and one in the stern. Each is laid like a broadside, from where
 * the captain points, but only within CHASE_ARC of dead ahead or dead astern: a narrow arc, so anywhere else the
 * pointer still trains the broadside as far round as it goes. CHASER: what they are, as guns.
 */
export const CHASE_ARC = 0.26;              // radians either side of the keel's line (about 15 degrees)
/** How far her chase guns train either side, with what parts are in them (traversing beds, wide ports). */
export const chaseArc = (ship) => CHASE_ARC * (ship?.stats?.chaseArc ?? 1);
export const CHASER = { power: 0.9, falloff: 0.6, speed: 1.2, spread: 0.6 };
export const CHASE_RELOAD = 6;             // seconds for a full crew to reload the chase guns
export const SWIVEL_RANGE = 60;            // art px: swivel guns (an upgrade) fire on their own at a foe this close
/** Where along her a chase gun stands: end +1 the bow gun, -1 the stern gun. */
export const chaseAlong = (ship, end) => (end > 0 ? ship.info.bow - 3 : ship.info.stern + 3);

/**
 * The chase aim that drops this shot on (tx, ty), { end, range, trav }, or null when the point is not within
 * CHASE_ARC of ahead or astern. trav is how far the gun is trained towards port (negative: starboard). As aimAt, it
 * allows for her running on while the ball flies.
 */
export function chaseAim(ship, ammo, tx, ty) {
  const arc = chaseArc(ship), fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
  const d0x = tx - ship.x, d0y = ty - ship.y, end = d0x * fx + d0y * fy >= 0 ? 1 : -1;
  if (Math.abs(Math.atan2(-d0x * fy + d0y * fx, end * (d0x * fx + d0y * fy))) > arc) return null;
  const along = chaseAlong(ship, end), mx = ship.x + fx * along, my = ship.y + fy * along;
  let px = tx, py = ty, aim = null;
  for (let i = 0; i < 3; i++) {
    const dx = px - mx, dy = py - my, al = (dx * fx + dy * fy) * end, ac = -dx * fy + dy * fx;
    aim = { end, range: Math.max(0, Math.hypot(dx, dy)), trav: clamp(Math.atan2(ac, Math.max(0.01, al)), -arc, arc) };
    const t = airTime(vzFor(ammo, aim.range)) / CHASER.speed;
    px = tx - fx * ship.speed * t; py = ty - fy * ship.speed * t;
  }
  return aim;
}

/** Where a chase gun's ball starts and how it sets off, before its scatter: as launch() does for a broadside gun. aim null: straight along her keel, at the shot's usual elevation. */
export function chaseLaunch(ship, end, ammo, aim) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading), rx = -fy, ry = fx;
  const trav = aim ? aim.trav : 0, c = Math.cos(trav), s = Math.sin(trav);
  const dx = fx * end * c + rx * s, dy = fy * end * c + ry * s;
  const along = chaseAlong(ship, end), gs = CHASER.speed;
  const vz = aim ? vzFor(ammo, aim.range) : (ammo.vz[0] + ammo.vz[1]) / 2;
  return {
    x: ship.x + fx * along, y: ship.y + fy * along, z: MUZZLE_Z,
    dx, dy, out: ammo.speed * gs, vz: vz * gs, g: GRAVITY * gs * gs,
    vx: fx * ship.speed + dx * ammo.speed * gs, vy: fy * ship.speed + dy * ammo.speed * gs,
  };
}

/**
 * The mortar (a fitting): a squat gun amidships that lobs a bomb high over anything in the way, land included, to
 * where the captain points, between MORTAR_MIN and MORTAR_MAX from her. It is wild (MORTAR_SCATTER of the range, and
 * more with a poor crew) and slow to load. The bomb bursts where it comes down (src/sim/world.js). It is the siege gun:
 * it reaches past a fort's guns (not a castle's), and a bomb on a fort's walls does them far more harm than a ball.
 */
export const MORTAR_MIN = 100;              // art px: no nearer than this, well clear of her own deck and of the fight alongside
export const MORTAR_MAX = 420;              // and no farther: well over twice a broadside's reach, past a fort's guns (390) but short of a castle's (430)
export const MORTAR_RELOAD = 16;            // seconds for a full crew
export const MORTAR_SCATTER = 0.1;          // of the range, how far off a bomb may fall, and BOMB_SLOP more
export const BOMB_SLOP = 6;
export const BOMB_R = 18;                   // art px: a bomb bursting this near a hull still hurts her
const MORTAR_Z = 7;

/** Where a bomb would be laid for the pointer at (tx, ty): { x, y, d }, brought within the mortar's reach. */
export function mortarAim(ship, tx, ty) {
  const dx = tx - ship.x, dy = ty - ship.y, d0 = Math.hypot(dx, dy) || 1;
  const d = clamp(d0, MORTAR_MIN, MORTAR_MAX);
  return { x: ship.x + dx / d0 * d, y: ship.y + dy / d0 * d, d };
}

/** How long a bomb laid `d` out is in the air: it goes up high, so long. */
export const bombTime = (d) => 2.2 + d / 200;

/** The bomb's start and its way, to come down on (x, y): { x, y, z, vx, vy, vz, g, t }. */
export function mortarLaunch(ship, x, y) {
  const d = Math.hypot(x - ship.x, y - ship.y), t = bombTime(d);
  return { x: ship.x, y: ship.y, z: MORTAR_Z, vx: (x - ship.x) / t, vy: (y - ship.y) / t, vz: (0.5 * GRAVITY * t * t - MORTAR_Z) / t, g: GRAVITY, t };
}

/** Make a captain's mortar aim safe: a point (x, y) she means, or null. */
export function cleanMortar(aim) {
  const x = Number(aim?.x), y = Number(aim?.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}
