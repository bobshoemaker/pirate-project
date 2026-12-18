/**
 * The NPC captains: merchantmen plying between ports, the Crown's navy
 * patrolling its waters, and pirates hunting the trade lanes. On a voyage
 * (src/sim/voyage.js) some merchantmen sail with an escort, warships patrol
 * round the forts (ai.patrol), and the pirates cruise the lanes (world.cruise).
 *
 * They sail the same ships by the same rules as the players: they have to
 * tack to get upwind, keep off the rocks, and bring a broadside to bear.
 */
import { BEST_UPWIND, DT, STORE_USE, clamp, wrap } from './ship.js';
import { hostile } from './factions.js';
import { allowedAmmo } from '../ships.js';
import { portOwner } from './factions.js';

const LOOK = [60, 130, 230];       // art px ahead the lookout watches for land
const SHIP_LOOK = [35, 75, 120];   // and for other ships
export const SEARCH_TIME = 30;     // seconds a hunter who has lost her quarry in the fog looks about where she saw her last
const KEG_LOOK = 150;              // art px ahead the lookout watches for powder kegs afloat (World.dropKeg)
const KEG_CLEAR = 10;              // and how much water she leaves between her side and one, beyond what sets it off
/** How many powder kegs a pirate carries to drop in the path of a chaser (a consumable for captains; flee drops them). */
export const PIRATE_KEGS = [0, 1, 2, 3];
const KEG_EVERY = 4;               // seconds between the kegs she drops, so they lie spread along her wake

/**
 * The heading to make for a point: straight there if the wind allows,
 * otherwise close hauled on whichever tack serves best, going about when the
 * other tack has become the better one by a fair margin.
 */
export function headingFor(ship, tx, ty, wind, ai) {
  const b = Math.atan2(ty - ship.y, tx - ship.x);
  const off = Math.PI - Math.abs(wrap(wind.angle - b));
  const close = (ship.stats?.bestUpwind ?? BEST_UPWIND) + 0.06;
  if (off >= close) { ai.tack = 0; return b; }
  const from = wind.angle + Math.PI;
  const h1 = from + close, h2 = from - close;
  const d1 = Math.abs(wrap(h1 - b)), d2 = Math.abs(wrap(h2 - b));
  if (!ai.tack) ai.tack = d1 < d2 ? 1 : -1;
  const cur = ai.tack > 0 ? d1 : d2, other = ai.tack > 0 ? d2 : d1;
  if (other + 0.55 < cur) ai.tack = -ai.tack;
  return ai.tack > 0 ? h1 : h2;
}

/**
 * Whether a powder keg afloat lies in her path sailing the way hh: close enough to her track over the next KEG_LOOK px
 * that her side would touch it, with a little to spare. Any keg, armed or still arming (it will be by the time she
 * gets there), and her own as much as anyone's.
 */
function kegInPath(ship, hh, kegs) {
  const fx = Math.cos(hh), fy = Math.sin(hh), wide = ship.info.beam + STORE_USE.keg.touch + KEG_CLEAR;
  return kegs.some((g) => {
    const dx = g.x - ship.x, dy = g.y - ship.y, al = dx * fx + dy * fy;
    return al > 0 && al < KEG_LOOK + ship.half && Math.abs(-dx * fy + dy * fx) < wide;
  });
}

/**
 * Bear away from land, a cay, another ship or a powder keg ahead: the nearest clear heading to the one wanted. Land
 * and hulls come first: if no heading clears a keg as well, she takes her chance with the keg.
 */
export function avoid(ship, h, env, ai) {
  // other hulls close ahead (not the one she means to fight or lay alongside): ships collide (collide.js)
  const hulls = env.near ? env.near(ship.x, ship.y, 170).filter((o) => o !== ship && o.id !== ai.target && !o.gone && !(o.sinking && o.sunk > 10)) : [];
  const clearAt = (hh) => LOOK.every((L) => {
    const x = ship.x + Math.cos(hh) * L, y = ship.y + Math.sin(hh) * L;
    if (env.chart.dist(x, y) < 40) return false;
    return !env.cays.near(x, y).some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 22);
  }) && hulls.every((o) => SHIP_LOOK.every((L) => {
    // where she'll be after sailing L, against where the other will be by then
    const t = L / Math.max(ship.speed, 12), ox = o.x + Math.cos(o.heading) * o.speed * t, oy = o.y + Math.sin(o.heading) * o.speed * t;
    return Math.hypot(ship.x + Math.cos(hh) * L - ox, ship.y + Math.sin(hh) * L - oy) > o.half * 0.7 + ship.info.beam + 14;
  }));
  const kegs = env.kegs ? env.kegs(ship.x, ship.y, KEG_LOOK + ship.half + 30) : [];
  const tests = kegs.length ? [(hh) => clearAt(hh) && !kegInPath(ship, hh, kegs), clearAt] : [clearAt];
  for (const clear of tests) {
    if (clear(h)) return h;
    for (let k = 1; k <= 12; k++) {
      // try the side she turned to last time first, so she doesn't dither
      for (const s of ai.dodge > 0 ? [1, -1] : [-1, 1]) {
        const hh = h + s * k * 0.22;
        if (clear(hh)) { ai.dodge = s; ai.tack = 0; return hh; }
      }
    }
  }
  return h + Math.PI;
}

export function steer(ship, h) {
  ship.helm = clamp(wrap(h - ship.heading) * 2.2, -1, 1);
}

/** Follow a route of waypoints. Returns true once she has arrived. */
export function followRoute(ship, ai, env) {
  const r = ai.route;
  if (!r || !r.length) return true;
  // skip ahead to a later waypoint she can already see clear
  while (r.length > 1 && Math.hypot(r[0][0] - ship.x, r[0][1] - ship.y) < 260) r.shift();
  const [tx, ty] = r[0];
  if (r.length === 1 && Math.hypot(tx - ship.x, ty - ship.y) < 200) { r.shift(); return true; }
  steer(ship, avoid(ship, headingFor(ship, tx, ty, env.wind, ai), env, ai));
  return false;
}

/**
 * The shot an NPC captain wants in her guns: grape when the enemy is close aboard (under 70 px, and she keeps it till
 * she is past 90), chain now and then while her rigging is worth cutting (a fresh choice every CHAIN_THINK seconds), round
 * otherwise. She loads it as a captain does (Ship.loadShot), so a change of shot costs her the same half a reload.
 */
const CHAIN_THINK = 15;
function chooseShot(ship, target, d, world, ai, chain) {
  if (!(ai.shotThink > world.t)) { ai.shotThink = world.t + CHAIN_THINK; ai.chain = Math.random() < chain; }
  let want = d < 70 || (ship.ammo === 'grape' && d < 90) ? 'grape' : ai.chain && target.rigging > 0.6 ? 'chain' : 'round';
  if (!allowedAmmo(ship.loadout.battery).includes(want)) want = 'round';
  ship.loadShot(want);
}

/**
 * Close with an enemy and fight her: run down on her, then lie broadside on
 * at gunshot, firing as she comes abeam. Grape up close, otherwise round shot,
 * or chain now and then to cripple her rig.
 */
export function engage(ship, target, env, world, ai) {
  const dx = target.x - ship.x, dy = target.y - ship.y, d = Math.hypot(dx, dy);
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
  const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;
  const reach = ship.stats.range || 1;
  ship.sail = d > 300 * reach ? 2 : 1;
  let h;
  if (d > 230 * reach) {
    // lead her a little: make for where she will be
    const lead = Math.min(4, d / 60);
    const tx = target.x + Math.cos(target.heading) * target.speed * lead;
    const ty = target.y + Math.sin(target.heading) * target.speed * lead;
    h = headingFor(ship, tx, ty, env.wind, ai);
  } else {
    const b = Math.atan2(dy, dx);
    if (ai.side === undefined || Math.abs(wrap(b + ai.side * Math.PI / 2 - ship.heading)) > 2.4) {
      ai.side = Math.abs(wrap(b + Math.PI / 2 - ship.heading)) < Math.abs(wrap(b - Math.PI / 2 - ship.heading)) ? 1 : -1;
    }
    // too close and she opens the range a little; too far and she edges in
    const bend = d < 80 * reach ? -0.45 : d > 160 * reach ? 0.4 : 0;
    h = b + ai.side * (Math.PI / 2 - bend);
  }
  steer(ship, avoid(ship, h, env, ai));
  if (d < 230 * reach) chooseShot(ship, target, d, world, ai, 0.3);
  if (d < 165 * reach && Math.abs(al) < ship.half && ship.reloadOf(Math.sign(ac) || 1) <= 0) world.fireBroadsides(ship, [Math.sign(ac) || 1]);
}

/** Run from an enemy: off the wind and away from her, firing back when she comes abeam. */
export function flee(ship, foe, env, world, ai) {
  const away = Math.atan2(ship.y - foe.y, ship.x - foe.x);
  // between straight away from her and a broad reach, which is her best point of sail
  const reach = env.wind.angle + (wrap(away - env.wind.angle) > 0 ? 0.7 : -0.7);
  const h = Math.atan2(Math.sin(away) + Math.sin(reach), Math.cos(away) + Math.cos(reach));
  ship.sail = 2;
  steer(ship, avoid(ship, h, env, ai));
  const dx = foe.x - ship.x, dy = foe.y - ship.y, d = Math.hypot(dx, dy);
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
  const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;
  dropKegAstern(ship, foe, world, ai, d, al, ac);
  if (d < 220 * (ship.stats.range || 1)) chooseShot(ship, foe, d, world, ai, 0.35);
  if (d < 150 * (ship.stats.range || 1) && Math.abs(al) < ship.half - 3 && ship.reloadOf(Math.sign(ac) || 1) <= 0) world.fireBroadsides(ship, [Math.sign(ac) || 1]);
}

/**
 * A pirate on the run drops a powder keg in the path of the ship chasing her: when the chaser is astern of her and
 * coming on, near enough that the keg lies across her way, a keg every few seconds while she has any (ai.kegs).
 */
function dropKegAstern(ship, foe, world, ai, d, al, ac) {
  if (ai.kegs === undefined) ai.kegs = ai.role === 'raider' ? PIRATE_KEGS[Math.floor(Math.random() * PIRATE_KEGS.length)] : 0;
  if (!(ai.kegs > 0) || !world.dropKeg || ship.lashed || ship.kegCooldown > 0 || (ai.kegAt ?? -Infinity) > world.t - KEG_EVERY) return;
  if (d < 50 || d > 260 || al > -ship.half || Math.abs(ac) > d * 0.5) return;      // not dead astern of her, near enough
  // and she is coming on: her bow pointed at us, near enough
  const toUs = Math.atan2(ship.y - foe.y, ship.x - foe.x);
  if (Math.abs(wrap(toUs - foe.heading)) > 0.6 || foe.speed < 8) return;
  world.dropKeg(ship);
  ai.kegs--; ai.kegAt = world.t;
}

/**
 * A merchant crew is paid to carry cargo, not to die for it, but some stand more than others: each has her own nerve
 * (ai.nerve, 0 the most timid to 1 the stoutest, drawn the first time she is fired on). She strikes her colors once
 * she is knocked about (hull under 80% for the most timid, down to 60% for the stoutest: a few broadsides), has lost
 * a good part of her people (20 to 35%) or her rigging (30 to 50%), or once an armed pursuer has hung on her within
 * gunshot long enough (MERCHANT_PRESSED seconds, more for a stout crew, twice as fast alongside within hail). A shot
 * or two from close by is not enough by itself. One that has been stripped once runs for it next time rather than
 * strike again.
 */
export const MERCHANT_PRESSED = [10, 25];
/**
 * Now and then a merchant master would sooner go down than give up his ship: DIEHARD_SHARE of merchantmen (ai.diehard,
 * drawn the first time one is fired on; never the treasure galleon, who has her own rule) never strike at sea. She runs
 * out her guns and turns to fight whoever fired on her till she sinks, and boarded, her people fight to the last man
 * (src/sim/boarding.js).
 */
export const DIEHARD_SHARE = 0.15;
export function beaten(ship, foe) {
  const ai = ship.ai;
  if (ai.spared) return ship.hull < 25;
  // a treasure galleon is no shorthanded merchantman: she fights till she is badly knocked about
  if (ai.treasure) return ship.hull < 40 || ship.crew < ship.crewMax * 0.45;
  const n = ai.nerve ??= Math.random();
  const d = Math.hypot(foe.x - ship.x, foe.y - ship.y);
  // an armed pursuer she can't shake off, hanging on her quarter within gunshot, wears her down
  ai.pressed = d < 170 ? (ai.pressed || 0) + DT * (d < 100 ? 2 : 1) : Math.max(0, (ai.pressed || 0) - DT * 0.5);
  return ship.hull < 80 - 20 * n || ship.crew < ship.crewMax * (0.8 - 0.15 * n) || ship.rigging < 0.7 - 0.2 * n
    || ai.pressed > MERCHANT_PRESSED[0] + (MERCHANT_PRESSED[1] - MERCHANT_PRESSED[0]) * n;
}

/**
 * Struck: she lies hove to, sails furled and guns silent, while whoever beat
 * her comes alongside to plunder her (World.updatePrizes). Stripped, or left
 * alone for a while, she makes sail again for wherever she was going.
 */
function heaveTo(ship, world, env, ai) {
  ship.sail = 0; ship.helm = 0;
  const s = ai.struck;
  const done = s.stripped ? world.t - s.stripped > 8 : world.t - s.seen > 90;
  if (!done) return;
  ai.struck = null; ai.spared = true; ship.aggro = null; ai.target = null; ai.hunting = false;
  ai.route = ai.dest ? world.routeTo(ship, ai.dest) : null;
}

/** Look about for a ship to attack: the nearest she is hostile to that she can make out (not past the fog), preferring the kind she hunts. */
function lookout(ship, world, range, prefer, by = ship, ok = null) {
  let best = null, bd = Infinity;
  for (const o of world.shipsNear(ship.x, ship.y, range)) {
    if (o === ship || o === by || o.gone || o.ai?.struck || !hostile(by, o, world.t) || (ok && !ok(o))) continue;
    if (world.inSight && !world.inSight(ship, o)) continue;
    let d = Math.hypot(o.x - ship.x, o.y - ship.y);
    if (prefer && !prefer(o)) d += 350;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Is another hunter of her kind (a patrol, or a pirate) already fighting this ship? Then she leaves it to her. */
function takenBy(o, ship, world) {
  for (const n of world.shipsNear(o.x, o.y, 700)) {
    if (n === ship || n.sinking || !n.ai || n.ai.role !== ship.ai.role || n.ai.broke) continue;
    if (n.ai.target === o.id && n.ai.hunting) return true;
  }
  return false;
}

/**
 * Below about a third of her hull a warship or a pirate has had enough. A
 * pirate beaten by a captain strikes her colours and can be plundered like a
 * merchantman (once; next time she runs); a warship breaks off and runs for it,
 * and won't come back to that fight for a while. Returns true while she is running.
 */
export const BREAK_HULL = 35;

// A chase has its limits (Crown hunters sent after a captain excepted: following her is what they are for):
export const ESCORT_LEASH = 500;   // art px from her charge: an escort chases no one further off it than this
const ESCORT_RETURN = 0.8;         // and once she has turned back, takes them up again only inside this share of it
export const CHASE_IDLE = 90;      // s: a patrol gives up a chase in which no one has hit anyone for this long
export const CHASE_REACH = 1500;   // art px: or one that has drawn her this far from where it began,
const CHASE_REACH_IDLE = 15;       // s: unless they are still trading hits
export const CHASE_REST = 120;     // s: and she leaves that ship be this long after, unless it fires on her or near her

/** Has this chase gone on long enough? (A patrol's, after a ship that isn't her quarry.) */
function chaseOver(ship, target, world, ai) {
  // a new chase: another ship, or the same one taken up again after a spell apart (lost in the fog and searched for counts
  // as one chase)
  if (ai.chase?.id !== target.id || world.t - ai.chase.seen > SEARCH_TIME + 15) ai.chase = { id: target.id, t: world.t, x: ship.x, y: ship.y };
  const c = ai.chase;
  c.seen = world.t;
  const hit = (s, by) => Math.max(s.lastHit?.by === by.id ? s.lastHit.t : -Infinity, s.aggro?.by === by.id ? s.aggro.t : -Infinity);
  const idle = world.t - Math.max(c.t, hit(ship, target), hit(target, ship));
  return idle > CHASE_IDLE || (idle > CHASE_REACH_IDLE && Math.hypot(ship.x - c.x, ship.y - c.y) > CHASE_REACH);
}

/** She gives up the chase, and leaves that ship be for CHASE_REST. */
function dropChase(ship, target, world, ai) {
  (ai.cold ||= {})[target.id] = { at: world.t, until: world.t + CHASE_REST };
  ai.chase = null; ai.target = null; ai.hunting = false; ai.search = null; ai.lastSeen = null; ai.route = null; ai.look = 0;
  if (ship.aggro?.by === target.id) ship.aggro = null;
  if (target.owner) world.emit({ t: 'feed', to: target.owner, us: false, text: `The ${ship.name} breaks off the chase`, big: false, n: 0 });
}

/** Is she leaving this ship be after a chase? Not past CHASE_REST, nor once it has fired on her or a ship near her. */
function leftBe(ship, o, world, ai) {
  const c = ai.cold?.[o.id];
  if (!c) return false;
  if (world.t > c.until || world.shipsNear(ship.x, ship.y, 500).some((n) => n.lastHit?.by === o.id && n.lastHit.t > c.at)) {
    delete ai.cold[o.id];
    return false;
  }
  return true;
}
function brokeOff(ship, world, env, ai, foe) {
  const enemy = foe || (ai.target && world.ships.get(ai.target));
  if (!ai.broke && ship.hull < BREAK_HULL && enemy && !enemy.sinking) {
    if (ai.role === 'raider' && enemy.owner && !ai.spared) { world.strike(ship, enemy); return true; }
    ai.broke = { t: world.t, from: enemy.id };
    ai.target = null; ai.hunting = false;
    if (enemy.owner) world.emit({ t: 'feed', to: enemy.owner, us: false, text: `The ${ship.name} breaks off and runs`, big: true, n: 0 });
  }
  if (!ai.broke) return false;
  const from = world.ships.get(ai.broke.from);
  const away = !from || from.sinking || Math.hypot(from.x - ship.x, from.y - ship.y) > 1000;
  if (world.t - ai.broke.t > 120 || (away && world.t - ai.broke.t > 20)) {
    ai.broke = null; ship.aggro = null; ai.route = null;
    ai.look = 30 * 30;          // she keeps out of trouble for a while before she hunts again
    return false;
  }
  if (from && !away) { flee(ship, from, env, world, ai); return true; }
  ship.sail = 2;
  if (!ai.route || followRoute(ship, ai, env)) ai.route = nextLeg(ship, world, ai);
  return true;
}

/**
 * The captain a hunter was sent after (src/sim/sides.js, Voyage.updateHunters), while she is still on the chart. Gone,
 * out or sunk, the hunter stays on as one more patrol where she is.
 */
function quarryOf(ship, world, ai) {
  const q = world.ships.get(ai.quarry);
  const p = q?.owner && world.players?.get(q.owner);
  if (q && !q.gone && !q.sinking && p && p.ship === q && !p.voyage?.done) return q;
  ai.quarry = null; ai.report = null; ai.search = null;
  ai.patrol = { x: ship.x, y: ship.y }; ai.route = null;
  return null;
}

/** Someone fired on her: she remembers who, for a minute or so. */
function attacker(ship, world) {
  if (!ship.aggro) return null;
  const a = world.ships.get(ship.aggro.by);
  if (!a || a.gone || a.sinking || world.t - ship.aggro.t > 75 || Math.hypot(a.x - ship.x, a.y - ship.y) > 1300) { ship.aggro = null; return null; }
  return a;
}

/** One step of an NPC captain's thinking. */
export function think(ship, world, env) {
  const ai = ship.ai;
  if (ship.sinking || ai.role === 'prize') { ship.helm = 0; return; }   // a prize follows her captain (src/sim/boarding.js)
  if (ai.hove) { ship.sail = 0; ship.helm = 0; return; }                // a debug target, lying hove to to be boarded
  if (ai.rose) {
    // a prize her prisoners have retaken: she runs from the captain who took her (src/sim/boarding.js)
    const from = world.ships.get(ai.rose.from);
    if (from && !from.sinking) flee(ship, from, env, world, ai);
    else ship.sail = 2;
    return;
  }
  ai.look = (ai.look || 0) - 1;
  const foe = attacker(ship, world);

  if (ai.role === 'escort') { escort(ship, world, env, ai, foe); return; }
  if (ai.role === 'trader') {
    if (ai.struck) { heaveTo(ship, world, env, ai); return; }
    if (foe) ai.moored = null;                                      // lying in harbor, she is off at the first sign of trouble
    if (foe && !ai.treasure && (ai.diehard ??= Math.random() < DIEHARD_SHARE)) {
      if (!ai.defiant) { ai.defiant = true; world.feed(ship, foe, `The ${ship.name} runs out her guns: she will not strike!`, true); }
      engage(ship, foe, env, world, ai); ai.fled = true;
      return;
    }
    if (foe && beaten(ship, foe)) { world.strike(ship, foe); return; }
    if (foe) { flee(ship, foe, env, world, ai); ai.fled = true; return; }
    if (ai.fled) { ai.fled = false; ai.route = world.routeTo(ship, ai.dest); }
    // got where she was bound, in a captain's sight: she lies there a while before she sets off again (src/sim/voyage.js)
    if (ai.moored) { ship.sail = 0; ship.helm = 0; return; }
    ship.sail = 2;
    if (followRoute(ship, ai, env)) ai.arrived = true;
    return;
  }

  // the navy and the pirates hunt; beaten, a pirate strikes and a warship breaks off
  if (ai.struck) { heaveTo(ship, world, env, ai); return; }
  if (brokeOff(ship, world, env, ai, foe)) return;
  // fired on from out of the fog: she can't make out who, but she makes for where the shot came from
  const seenFoe = foe && (!world.inSight || world.inSight(ship, foe, true)) ? foe : null;
  if (foe && !seenFoe && ship.aggro && ship.aggro.t !== ai.heardAt) {   // (brokeOff may just have let the grudge go)
    ai.heardAt = ship.aggro.t;
    ai.search = { x: foe.x, y: foe.y, until: world.t + SEARCH_TIME };
  }
  const quarry = ai.quarry ? quarryOf(ship, world, ai) : null;
  if (ai.look <= 0) {
    ai.look = 30;
    const range = ai.role === 'navy' ? 850 : 700;
    const prefer = ai.role === 'raider' ? (o) => o.faction === 'trade' : null;
    // she leaves a ship another of her kind is already fighting, unless it fired on her
    const free = (o) => !takenBy(o, ship, world) && !leftBe(ship, o, world, ai);
    // a hunter goes for her quarry first, whatever side the quarry sails for, once she can make her out
    const seenQuarry = quarry && Math.hypot(quarry.x - ship.x, quarry.y - ship.y) < 1500 && (!world.inSight || world.inSight(ship, quarry, true)) ? quarry : null;
    const t = seenFoe || seenQuarry || lookout(ship, world, range, prefer, ship, free);
    ai.target = t ? t.id : null;
  }
  // a hunter out of sight of her quarry makes for where the last report put her (Voyage.updateHunters)
  if (quarry && !ai.target && ai.report && ai.report.t !== ai.heardReport) {
    ai.heardReport = ai.report.t;
    ai.search = { x: ai.report.x, y: ai.report.y, until: world.t + 75 };
  }
  const target = ai.target && world.ships.get(ai.target);
  if (target?.ai?.struck && !target.ai.struck.stripped && ai.role === 'raider') {
    // she has struck: lay her alongside and take what she carries (World.updatePrizes)
    const d = Math.hypot(target.x - ship.x, target.y - ship.y);
    steer(ship, avoid(ship, Math.atan2(target.y - ship.y, target.x - ship.x), env, ai));
    ship.sail = d > 140 ? 2 : d > 45 ? 1 : 0;
    return;
  }
  if (target?.ai?.struck) { ai.target = null; ai.look = 0; }      // nothing more to fight for
  // a patrol doesn't chase a ship over the whole sea: one that keeps out of reach, she lets go
  else if (target && ai.role === 'navy' && target.id !== ai.quarry && chaseOver(ship, target, world, ai)) dropChase(ship, target, world, ai);
  else if (target && !target.gone && !target.sinking && Math.hypot(target.x - ship.x, target.y - ship.y) < 1500) {
    if (!world.inSight || world.inSight(ship, target, true)) {
      if (!ai.hunting) ai.hunting = true;
      ai.search = null;
      ai.lastSeen = { id: target.id, x: target.x, y: target.y };
      engage(ship, target, env, world, ai);
      return;
    }
    // lost in the fog: she makes for where she last made her out, and looks about there for a while
    const at = ai.lastSeen?.id === target.id ? ai.lastSeen : target;
    ai.search = { x: at.x, y: at.y, until: world.t + SEARCH_TIME };
    ai.look = 0;
  }
  ai.target = null;
  if (ai.hunting) { ai.hunting = false; ai.route = null; }
  if (ai.search && world.t < ai.search.until && Math.hypot(ai.search.x - ship.x, ai.search.y - ship.y) > 80) {
    ship.sail = 2;
    steer(ship, avoid(ship, headingFor(ship, ai.search.x, ai.search.y, env.wind, ai), env, ai));
    return;
  }
  ai.search = null;
  ship.sail = ai.role === 'navy' ? 1 : 2;
  if (!ai.route || followRoute(ship, ai, env)) ai.route = nextLeg(ship, world, ai);
}

/**
 * An escort keeps station on her merchantman's quarter, and turns on whoever
 * fires on either of them, or comes at her charge meaning harm. With her
 * charge sunk or safe home, she patrols where she is.
 */
function escort(ship, world, env, ai, foe) {
  const ward = world.ships.get(ai.ward);
  if (ship.hull < BREAK_HULL && foe) {
    // beaten: she leaves her charge to its fate and runs, and patrols where she is afterwards
    ai.role = 'navy'; ai.patrol = { x: ship.x, y: ship.y }; ai.route = null; ai.extra = true;
    brokeOff(ship, world, env, ai, foe);
    return;
  }
  let target = foe;
  if (!target && ward?.aggro && world.t - ward.aggro.t < 60) target = world.ships.get(ward.aggro.by);
  if (!target && ward && (ai.look || 0) <= 0) {
    ai.look = 30;
    target = lookout(ward, world, 380, null, ship);
  }
  // she chases no one far from her charge: past ESCORT_LEASH off it she turns back to her station, and comes on again
  // only if they come back at it
  if (target && ward && !ward.gone && !ward.sinking) {
    const off = Math.hypot(target.x - ward.x, target.y - ward.y);
    if (off > ESCORT_LEASH * (ai.turnedBack === target.id ? ESCORT_RETURN : 1)) {
      if (ai.turnedBack !== target.id) {
        ai.turnedBack = target.id;
        if (target.owner) world.emit({ t: 'feed', to: target.owner, us: false, text: `The ${ship.name} turns back to her charge`, big: false, n: 0 });
      }
      target = null;
    } else if (ai.turnedBack === target.id) ai.turnedBack = null;
  }
  // she fights only what she can make out: a foe lost in the fog, she stays by her charge
  if (target && !target.gone && !target.sinking && Math.hypot(target.x - ship.x, target.y - ship.y) < 1300 && (!world.inSight || world.inSight(ship, target, true))) {
    engage(ship, target, env, world, ai);
    return;
  }
  // lying by her charge where she put in, while a captain can see them (src/sim/voyage.js)
  if (ai.moored) { ship.sail = 0; ship.helm = 0; return; }
  // she goes off with her charge: over the horizon after her if she sailed off the chart, else there and then
  if (ward?.ai?.arrived && !ai.leaving) { if (ward.ai.exit) ai.leaving = ward.ai.exit; else { ai.arrived = true; return; } }
  if (ai.leaving) {
    ship.sail = 2;
    steer(ship, avoid(ship, headingFor(ship, ai.leaving[0], ai.leaving[1], env.wind, ai), env, ai));
    return;
  }
  if (!ward || ward.gone || ward.sinking) {
    // her charge lost: she stays to patrol where it happened (not counted among the regular patrols)
    ai.role = 'navy'; ai.patrol = { x: ship.x, y: ship.y }; ai.route = null; ai.extra = true;
    return;
  }
  const side = ai.station || 1, fx = Math.cos(ward.heading), fy = Math.sin(ward.heading);
  const sx = ward.x - fx * 150 - fy * side * 80, sy = ward.y - fy * 150 + fx * side * 80;
  const d = Math.hypot(sx - ship.x, sy - ship.y);
  ship.sail = d > 160 ? 2 : 1;
  const h = d < 60 ? ward.heading : headingFor(ship, sx, sy, env.wind, ai);
  steer(ship, avoid(ship, h, env, ai));
}

/** Where a hunter goes next: the navy patrols round its home port; pirates cruise between ports, lying in wait on the lanes. */
function nextLeg(ship, world, ai) {
  if (ai.role === 'navy' && ai.patrol) {
    // on a voyage: a beat round the fort she guards
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2, r = 500 + Math.random() * 2200;
      const x = ai.patrol.x + Math.cos(a) * r, y = ai.patrol.y + Math.sin(a) * r;
      if (x > 200 && y > 200 && x < world.chart.frame.w - 200 && y < world.chart.frame.h - 200 && world.chart.dist(x, y) > 250) {
        return world.nav.route(ship.x, ship.y, x, y) || [[x, y]];
      }
    }
    return [[ai.patrol.x, ai.patrol.y]];
  }
  if (ai.role !== 'navy' && world.cruise) return world.cruise(ship);
  if (ai.role === 'navy') {
    const home = world.portById.get(ai.home);
    // a crown port it can patrol from: its own, or the nearest still held for the Crown
    let base = home;
    if (!base || portOwner(base.control) !== 'crown') {
      base = world.nearestPort(ship.x, ship.y, (p) => portOwner(p.control) === 'crown') || home;
      ai.home = base.id;
    }
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2, r = 900 + Math.random() * 5000;
      const x = base.x + Math.cos(a) * r, y = base.y + Math.sin(a) * r;
      if (world.chart.dist(x, y) > 250) return world.nav.route(ship.x, ship.y, x, y) || [[x, y]];
    }
    return [[base.x, base.y]];
  }
  const ports = world.ports.filter((p) => Math.hypot(p.x - ship.x, p.y - ship.y) < 32000 && Math.hypot(p.x - ship.x, p.y - ship.y) > 2500);
  const p = ports[Math.floor(Math.random() * ports.length)] || world.ports[Math.floor(Math.random() * world.ports.length)];
  // lie off the port rather than sail into its fort's range
  const a = Math.random() * Math.PI * 2;
  let x = p.x + Math.cos(a) * 1400, y = p.y + Math.sin(a) * 1400;
  if (world.chart.dist(x, y) < 200) { x = p.x; y = p.y; }
  return world.nav.route(ship.x, ship.y, x, y) || [[x, y]];
}
