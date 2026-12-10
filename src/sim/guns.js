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
export function cleanAim(aim) {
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
