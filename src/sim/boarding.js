import { weight, ITEMS, goldEntries, putLot, isGold, entryLeft } from './inventory.js';
import { deed, shipKind } from './deeds.js';
import { holdOf, holdValue, addToHold, lotsIn } from './plunder.js';
import { joinFleet } from './fleet.js';
/**
 * Boarding and prizes.
 *
 * A ship shot down to BOARD_HULL or less can be boarded: run alongside her,
 * near enough and slow enough, and send the boarders over (the 'board'
 * order). She is brought to, the boarder pulls in alongside her, the two are
 * lashed together and gangplanks run across, and the crews fight it out for a
 * few seconds (the browser draws the planks and the men crossing them). Who wins turns on how many men each side has, what kind of
 * men they are (merchant seamen, a navy's drilled crews, pirates, marines),
 * and above all on the state of the two ships: the one with the sounder hull
 * has a big advantage.
 *
 *   - The boarders win: everything in her hold is theirs, and her stores and
 *     fittings besides (STORES of what she is worth), far more than sinking
 *     her would float free. Then either her people strike and she is taken as
 *     a prize, or they fight to the last and the hulk is fired.
 *   - The boarders are thrown back: they lose men, and the lashings are cut.
 *
 * A prize joins the captain's fleet: she follows in her wake, keeping up
 * whatever the captain's speed, but with a scratch crew and a battered hull
 * (PRIZE_HULL) she fights weakly. On a voyage the prizes that get out with
 * their captain are sold, with what they carry; in the open world they are
 * sold with the cargo in port. A prize whose captain is sunk is scuttled.
 *
 * A boarder (the war canoe's trait) needn't batter her first: she can lay any
 * ship aboard at any hull, and her men fight BOARDER_FIERCE harder.
 *
 * The World (src/sim/world.js) calls in here each step; only captains board,
 * and only NPC ships can be boarded.
 */
import { CLASSES } from '../ships.js';
import { loseCrew, poisson } from '../damage.js';
import { clamp, wrap, TAU, SAIL_SPEED, STORE_USE } from './ship.js';

export const BOARD_HULL = 50;        // hull (of 100) at or below which she can be boarded
export const BOARDER_FIERCE = 1.3;   // a boarder's men fight this much harder
export const BOARD_SPEED = 30;       // px/s: how much faster or slower than her she may be going
export const GRAPNEL_HULL = 65;      // grapnels (a fitting) board a ship still this sound
const GRAPNEL_REACH = 40;            // px farther off they can be thrown
const GRAPNEL_SPEED = 1.6;           // and at this much more difference of speed
const ROUND = 2;                     // seconds a round of the fight takes (the men's losses are rolled once a round)
const APPROACH = 6;                  // seconds at most to run in alongside her; she is lashed on then wherever she lies
const PLANKS = 0.7;                  // seconds from lashing on to the first blows: the gangplanks run out
export const MIN_ROUNDS = 5;          // a fight decided sooner still runs this long on deck before it is called (ten seconds), so it can be seen
const HARRIED_ROUND = 1;             // seconds a round takes once a third ship fires on either of them: no minimum then either
export const CLAIM_TIME = 30;        // seconds the crates of a ship sunk under her boarder are the boarder's alone to search
const CLAIM_GRACE = 5;               // seconds after the boarding ends that her sinking still counts as sunk under the boarder
const SHOVE = 0.45;                  // cutting loose, she shoves off at this share of her best speed
const SHOVE_TURN = 0.25;             // and her head goes this far (radians) away from the other ship
const MAX_ROUNDS = 12;
export const BOARD_GAP = 9;          // px of water between the two hulls lashed alongside: the gangplanks span it
const RATE = 0.08;                   // men a fighting man puts down a round, before quality and the ships' state
export const STORES = 0.12;          // her stores and fittings, as a share of what she is worth, on top of her hold
export const PRIZE_SALE = 0.2;       // what a prize fetches, as a share of what she is worth new
export const PRIZE_HULL = 30;        // a prize's hull, at best
const PRIZE_CREW = 0.25;             // her crew's share left to sail her
const PRIZE_WEAK = 0.35;             // a prize's guns and men fight at this
const WAKE_STEP = 14;                // art px between points of the captain's wake her prizes follow
const WAKE_MAX = 260;
// where a prize keeps station: her own distance astern and off to one side of her captain's wake,
// each wandering slowly, so she doesn't sit in his wake like a ship on a string
const KEEP_BACK = [70, 150];          // px astern of the ship ahead of her, more or less
const KEEP_OFF = [40, 120];           // px off to one side of the wake, more or less
const KEEP_SWING = [35, 45];          // px each of those swings in and out by
const KEEP_CLEAR = 120;               // px her station keeps off the land; nearer, she closes in on the wake
// her people are held below under a guard of her captain's men; while the captain fights, they may rise
export const RANSOM = 12;                    // gold each prisoner fetches when she is sold
const GUARD_START = 2;                // of the captain's men put aboard to guard them when she strikes
const GUARD_STEP = 2;                 // men sent across or called back at a time
const GUARD_MAX = 12;
const KEEP_CREW = 4;                  // men the captain keeps at least, sending guards across
const ALONGSIDE = 250;                // px: near enough to send men across in the boats, or shift cargo
const UNREST_RATE = 0.03;             // a second, at even odds, far off, with her captain hard pressed
export const UNREST_WARN = 0.6;       // the prize crew sends word of trouble below
const UNREST_CALM = 0.03;             // a second it settles, out of a fight
const RISE_GRACE = 5;                 // seconds into a fight before anything stirs below
const RISE_FAR = [150, 600];          // px off her captain: from the first the prisoners grow bolder, by the second as bold as they get
const RISEN_GONE = 900;               // px clear of her captain a risen prize has got away

/**
 * What kind of fighting men she carries. Swivels help only loaded: a captain's ship needs swivel shot in her hold
 * (World.hasShot; without a world to ask, as when only the sums are wanted, they count).
 */
export function crewQuality(s, world = null) {
  const role = s.ai?.role;
  let q = s.prizeOf ? PRIZE_WEAK : s.owner ? 1 : role === 'trader' ? 0.6 : role === 'raider' ? 1.25 : role === 'navy' || role === 'escort' ? 1.1 : 1;
  const swivels = s.stats.swivels && (!world || world.hasShot(s, 'swivel')) ? s.stats.swivels : 0;
  q *= 1 + 0.35 * (s.stats.marines || 0) + 0.15 * swivels;
  if (s.stats.boarder) q *= BOARDER_FIERCE;
  return q * (s.stats.boardPower ?? 1)          // boarding axes, grenadoes, an arms chest (parts)
    * (s.grogLeft > 0 ? STORE_USE.grog.board : 1);   // a grog ration (a consumable)
}

/** The boarders' edge from the state of the two ships, up to three to one: above 1 when hers is the sounder hull. */
export const hullEdge = (a, d) => clamp(((a.hull + 20) / (d.hull + 20)) ** 1.3, 1 / 3, 3);
/** Each side's fighting strength: her men, what kind of men, and half the hull edge each way (so the edge counts once). */
const strength = (s, edge, world) => s.crew * crewQuality(s, world) * Math.sqrt(edge);

/** How near two ships must lie to board, centre to centre. */
export const boardRange = (a, d) => Math.max(a.half, d.half) + a.info.beam + d.info.beam + 25 + (a.stats?.grapnels ? GRAPNEL_REACH * (a.stats.grapnelReach ?? 1) : 0);

/** What she is worth taken: her hold, and her stores and fittings. */
export const plunderOf = (d) => Math.round(holdValue(d) + (d.plundered ? 0 : STORES * (CLASSES[d.cls]?.value || 0)));     // her stores and specie go once: not again when a prize that rose is retaken
/** What a prize fetches sold, with what she carries. */
// (and a treasure galleon's treasure, src/sim/voyage.js, sold with her)
export const prizeValue = (s) => Math.round(holdValue(s) + PRIZE_SALE * (CLASSES[s.cls]?.value || 0) + RANSOM * (s.captive?.prisoners || 0));

/**
 * A prize brought out of a voyage with her captain. She joins the fleet if it has a berth for her, with her guns and
 * fittings, her prize crew and her hull as patched, and what is left in her hold laid out in it; what her hold has no
 * room for goes into the storehouse. With the fleet full she is sold where she lies (PRIZE_SALE of her worth) and all
 * her goods go into the storehouse. Either way her coin, and her prisoners' ransom, come home as gold.
 * Returns { name, cls, kept (her id in the fleet, or null), gold (what she adds to the haul), stored (lots put in the
 * storehouse) }.
 */
export function homePrize(profile, q) {
  const lots = lotsIn(holdOf(q));
  const coin = lots.filter(isGold).reduce((n, e) => n + entryLeft(e), 0), goods = lots.filter((e) => !isGold(e));
  const ransom = RANSOM * (q.captive?.prisoners || 0);
  const condition = { ...q.state(), held: false, cargo: 0, lastHit: null, fire: 0, wreck: null, sinking: false, sunk: 0 };
  const joined = joinFleet(profile, q.cls, q.loadout, condition, goods, { cls: q.cls, holdMax: q.holdMax }, putLot);
  const sale = joined ? 0 : Math.round(PRIZE_SALE * (CLASSES[q.cls]?.value || 0));
  const stored = joined ? joined.left : goods;
  for (const e of stored) putLot(profile.inventory, 'stash', e);
  return { name: q.name, cls: q.cls, kept: joined?.record.id || null, gold: coin + ransom + sale, stored: stored.length };
}

/** The hull `a` must batter a ship down to before she can board her: 50%, or 65% with grapnels. */
export const boardHull = (a) => (a.stats?.grapnels ? Math.min(95, GRAPNEL_HULL + (a.stats.grapnelHull || 0)) : BOARD_HULL);

/** Can `a` board this ship at all? (Not how near she is.) */
export const boardable = (d, a) => !d.owner && !d.prizeOf && !d.sinking && !d.gone && d.hull > 0 && d.hull <= boardHull(a);

/** Why `a` can't board `d` just now, or null if she can. */
export function boardBlock(world, a, d) {
  if (!boardable(d, a)) return d.hull > boardHull(a) ? `Batter her below ${boardHull(a)}% first` : 'She can’t be boarded';
  if (Math.hypot(d.x - a.x, d.y - a.y) > boardRange(a, d)) return 'Run alongside her to board';
  const rel = Math.hypot(Math.cos(a.heading) * a.speed - Math.cos(d.heading) * d.speed, Math.sin(a.heading) * a.speed - Math.sin(d.heading) * d.speed);
  if (rel > BOARD_SPEED * (a.stats?.grapnels ? GRAPNEL_SPEED * (a.stats.grapnelSpeed ?? 1) : 1)) return 'Match her speed to board';
  if (a.crew < a.crewMax * 0.3) return 'Too few hands to board';
  if ([...world.boardings.values()].some((b) => b.d === d)) return 'She is already boarded';
  return null;
}

/** The ship she could board, nearest first: { ship, block } with block null if she can board her now. */
export function boardTarget(world, a) {
  let best = null, bd = Infinity;
  for (const d of world.shipsNear(a.x, a.y, 320)) {
    if (d === a || !boardable(d, a)) continue;
    const dist = Math.hypot(d.x - a.x, d.y - a.y);
    if (dist < bd) { bd = dist; best = d; }
  }
  return best && { ship: best, block: boardBlock(world, a, best) };
}

/** The 'board' order: grapple and send the boarders over, or, while they are over, call them back. */
export function startBoarding(world, p, say) {
  const a = p.ship;
  if (a.sinking) return;
  const on = world.boardings.get(a.id);
  if (on) { endBoarding(world, on); shoveOff(a, on.d); return say('Cut the lashings! The boarders scramble back and she shoves off'); }
  const t = boardTarget(world, a);
  if (!t) return say(a.stats.boarder ? 'Run alongside a ship to board her' : `Shoot a ship down below ${boardHull(a)}% hull, then run alongside her to board`);
  if (t.block) return say(t.block);
  const d = t.ship;
  // she lies alongside the way she came up: on the other's heading, or bow to stern if she was heading the other way
  const dir = Math.cos(a.heading - d.heading) >= 0 ? 1 : -1;
  world.boardings.set(a.id, { a, d, p, t: 0, since: world.t, clock: 0, lashed: false, dir, round: 0, startA: a.crew, startD: d.crew, side: sideOf(d, a) });
  // sunk under her boarder (by a third ship, or fired when carried), her crates are the boarder's to search first
  d.claimFor = { uid: p.profile.uid, name: p.profile.name, until: null };
  a.held = d.held = true;
  a.lashed = d.lashed = a.id;                     // neither works her guns on the other while they are lashed together
  world.struck(d, { from: a });                    // an attack: she remembers, and her escort comes; a Crown captain is a pirate for it
  world.feed(d, a, `Boarders away! Grapnels over the ${d.name}`, true);
  world.emit({ t: 'board', ship: a.id, at: d.id, x: a.x, y: a.y });
}

/** Which side of `a` the other ship `d` lies on: +1 port, -1 starboard. */
function sideOf(a, d) {
  const dx = d.x - a.x, dy = d.y - a.y;
  return -dx * Math.sin(a.heading) + dy * Math.cos(a.heading) > 0 ? 1 : -1;
}

/** Her best speed under all plain sail, px/s: what the shove off is a share of. */
export const shoveTop = (a) => SAIL_SPEED[2] * (a.maxSpeed || 1);

/** Cut loose: the boarders back aboard, she shoves off from the other's side with way on her, her head turned away. */
function shoveOff(a, d) {
  a.heading = wrap(a.heading + SHOVE_TURN * -sideOf(a, d));
  a.speed = Math.max(a.speed, SHOVE * shoveTop(a));
}

function endBoarding(world, b) {
  world.boardings.delete(b.a.id);
  if (b.d.claimFor && b.d.claimFor.until == null) b.d.claimFor.until = world.t + CLAIM_GRACE;
  world.emit({ t: 'boardEnd', ship: b.a.id, at: b.d.id, x: Math.round(b.a.x), y: Math.round(b.a.y) });
  b.a.held = false;
  b.a.lashed = b.d.lashed = 0;
  if (!b.d.prizeOf) b.d.held = false;
}

/**
 * The boarder runs in alongside. While the gap is wide she sails it: she
 * sheers in towards her station abeam of the other, the more the wider the
 * gap, runs up fast from astern and backs her sails if she has shot ahead, the
 * step carrying her on at the way and heading set here. Within a few yards,
 * drawn level with her station, or out of time, the grapnels go over and haul her the rest of the way in, and
 * lashed on she lies in station. Returns whether she lies alongside.
 */
const HAUL = 14;                     // px from her station at which the grapnels take over from her helm
function approach(a, d, b, dt) {
  // the heading she lies on: the other's, or the reverse of it (bow to stern)
  const H = b.dir < 0 ? wrap(d.heading + Math.PI) : d.heading;
  const fx = Math.cos(H), fy = Math.sin(H), nx = -fy, ny = fx;
  const dnx = -Math.sin(d.heading), dny = Math.cos(d.heading);
  const gap = a.info.beam + d.info.beam + BOARD_GAP;
  // the other's way, as it carries her along the line she lies on
  const match = d.speed * Math.cos(wrap(H - d.heading));
  // her station: abeam of the other, or a little towards the end she came up level with
  b.fore ??= clamp((a.x - d.x) * fx + (a.y - d.y) * fy, 0, d.half * 0.35);
  const tx = d.x + fx * b.fore + dnx * gap * b.side, ty = d.y + fy * b.fore + dny * gap * b.side;
  const ex = tx - a.x, ey = ty - a.y, dist = Math.hypot(ex, ey);
  const along = ex * fx + ey * fy, lat = ex * nx + ey * ny;
  // she sails in until she draws level with her station; past it (or close, or out of time) the grapnels go over
  if (along >= -8) b.behind = true;
  const hauled = b.lashed || dist < HAUL || (b.behind && along < -6) || b.t >= APPROACH;
  if (!hauled) {
    // her helm: the line she will lie on, turned in towards her station by the gap still to close
    // (straight, if she has shot past it and is backing down to it)
    const sheer = along < -10 ? 0 : clamp(Math.atan2(lat, Math.max(0, along) + 30), -0.55, 0.55);
    const turn = wrap(H + sheer - a.heading), most = 1.2 * dt;
    a.heading = wrap(a.heading + clamp(turn, -most, most));
    // her way: enough to keep with the other, and more to run up to her station, less (or backing
    // her sails) if she is past it; never quite losing way while there is a gap abeam and she isn't past
    const ahead = ex * Math.cos(a.heading) + ey * Math.sin(a.heading);
    let want = clamp(match + ahead * 1.5, -18, Math.max(match, 0) + 70);
    if (along > -10) want = Math.max(want, Math.min(25, Math.abs(lat)));
    a.speed += (want - a.speed) * (1 - Math.exp(-dt * 3));
  } else {
    // the grapnels: hauled in on the lines onto her station, lying on her line with no way of her own
    const k = 1 - Math.exp(-dt * 2.5);
    a.x += ex * k; a.y += ey * k;
    a.heading = wrap(a.heading + wrap(H - a.heading) * k);
    a.speed += (Math.max(0, match) - a.speed) * k;
  }
  return dist < 4 && Math.abs(wrap(H - a.heading)) < 0.2;
}

/** Each step: the boarder comes alongside, and once lashed on, every ROUND the crews trade blows. */
export function updateBoarding(world, dt) {
  for (const b of [...world.boardings.values()]) {
    const { a, d } = b;
    if (a.sinking || d.sinking || a.gone || d.gone || !world.ships.has(a.id) || !world.ships.has(d.id) || b.p.ship !== a) { endBoarding(world, b); continue; }
    // she is brought to and loses her way, and the boarder sails in to lie alongside her
    d.speed *= Math.exp(-dt * 0.6);
    a.slip = 0; d.slip = 0;
    b.t += dt;
    const close = approach(a, d, b, dt);
    if (!b.lashed) {
      if (!close && b.t < APPROACH) continue;
      b.lashed = true; b.clock = PLANKS;
    }
    // a third ship firing on either of them: no more holding the fight on deck to be watched, it is pressed home
    if (!b.harried && (harried(world, b, a) || harried(world, b, d))) {
      b.harried = true;
      b.clock = Math.min(b.clock, HARRIED_ROUND);
      const by = world.ships.get((harried(world, b, a) ? a : d).lastHit.by);
      world.emit({ t: 'toast', to: b.p.id, text: `Fired on${by?.name ? ` by the ${by.name}` : ''}! The boarders press the fight home.` });
    }
    if ((b.clock -= dt) > 0) continue;
    b.clock = b.harried ? HARRIED_ROUND : ROUND;
    b.round++;
    // decided already: the struggle on deck plays out a little longer before the colours come down
    if (b.decided) { if (b.round >= MIN_ROUNDS || b.harried) b.decided(); continue; }
    const edge = hullEdge(a, d);
    const fa = strength(a, edge, world), fd = strength(d, 1 / edge, world);
    // swivels loaded with their shot (a charge from her hold, if she is a captain's) sweep the deck as the boarders go over
    const swivels = b.round === 1 && a.stats.swivels && world.takeShot(a, 'swivel', 1) ? a.stats.swivels : 0;
    const opening = b.round === 1 ? poisson(1.5 * (swivels + (a.stats.marines || 0))) : 0;
    const downD = loseCrew(d, poisson(RATE * fa) + opening), downA = loseCrew(a, poisson(RATE * fd));
    if (downD) world.feed(d, a, 'Cut down in the boarding', false, downD);
    if (downA) world.feed(a, d, 'Boarders fall', false, downA);
    b.last = { downA, downD };
    // the smoke and crack of pistols and muskets both ways across the rails
    world.emit({ t: 'volley', ship: a.id, at: d.id, n: 4, x: Math.round(a.x), y: Math.round(a.y) });
    world.emit({ t: 'volley', ship: d.id, at: a.id, n: 3, x: Math.round(d.x), y: Math.round(d.y) });
    // her people break when they are cut to pieces or plainly beaten; the boarders give up sooner, being far from home
    const fa2 = strength(a, edge, world), fd2 = strength(d, 1 / edge, world);
    const broke = d.crew <= 0 || d.crew < b.startD * 0.5 || (fd2 < fa2 * 0.5 && Math.random() < 0.35);
    const repelled = a.crew < b.startA * 0.55 || (fa2 < fd2 * 0.5 && Math.random() < 0.35);
    let end = null;
    if (broke && !repelled) { const struck = d.crew > 0 && (d.crew >= b.startD * 0.3 || Math.random() < 0.5); end = () => win(world, b, struck); }
    else if (repelled) end = () => repel(world, b);
    else if (b.round >= MAX_ROUNDS) { const struck = Math.random() < 0.4; end = fa2 >= fd2 ? () => win(world, b, struck) : () => repel(world, b); }
    if (end && (b.round >= MIN_ROUNDS || b.harried)) end();
    else if (end) b.decided = end;
  }
}

/** Whether a ship in the boarding `b` has been hit since it began by a ship outside it (not one of her captain's prizes). */
function harried(world, b, s) {
  const h = s.lastHit;
  if (!h || h.t < b.since || h.by === b.a.id || h.by === b.d.id) return false;
  return world.ships.get(h.by)?.prizeOf !== b.p.id;
}

/** The boarders carry her. struck: her people threw down their arms, rather than being cut down to a man. */
function win(world, b, struck) {
  const { a, d, p } = b;
  endBoarding(world, b);
  // a merchant crew is quicker to strike than a man-of-war's, and a beaten one quicker than a fresh one
  // and one that had already struck her colours before the boarders came over all the more so
  const chance = clamp(0.15 + 0.4 * (1 - d.crew / Math.max(1, b.startD)) + (d.ai?.role === 'trader' ? 0.2 : 0) + (struck ? 0.2 : -0.1) + (d.ai?.struck ? 0.3 : 0), 0.1, 0.9);
  const surrender = d.crew > 0 && !d.ai?.diehard && Math.random() < chance;   // a die-hard's people never do (src/sim/ai.js)
  // her stores and the ship's specie, found once she is carried: coin in her hold, with the rest of what she carries,
  // for the boarders to take from alongside (the ledger, I) or, sunk, for whoever searches her crates
  if (!d.plundered) addToHold(holdOf(d), goldEntries(STORES * (CLASSES[d.cls]?.value || 0)));
  d.plundered = true;
  const name = d.name;
  if (surrender) {
    makePrize(world, d, p);
    world.emit({ t: 'toast', to: p.id, text: `The ${name} surrenders! She follows you as your prize. Pull up alongside her and open her hold (I) to take her cargo.` });
    world.news(`${p.profile.name} took the ${name} as a prize`);
  } else {
    // the last of them fought it out: the hulk is fired and left to go down
    world.emit({ t: 'toast', to: p.id, text: `You captured the ${name}, but her crew fought to the last man. She is set on fire and left to sink, and her cargo floats up in crates.` });
    world.news(`${p.profile.name} captured the ${name} by boarding`);
    d.crew = 0;
    d.lastHit = { by: a.id, t: world.t };
    d.founder(world.env);
  }
  if (p.voyage) p.voyage.boarded = (p.voyage.boarded || 0) + 1;
  deed(p, 'board');
  if (shipKind(d) === 'treasure' && !d.treasureTaken) { d.treasureTaken = true; deed(p, 'treasure'); }
  // taken counts for her sides as sunk does, once (src/sim/sides.js; Voyage.sinkSides)
  if (world.sinkSides) world.sinkSides(p, d, shipKind(d));
}

function repel(world, b) {
  const { a, d, p } = b;
  endBoarding(world, b);
  world.emit({ t: 'toast', to: p.id, text: `Boarders thrown back from the ${d.name}! ${b.startA - a.crew} men lost.` });
  world.feed(d, a, 'Boarders repelled', true);
}

/** She has struck: a scratch crew under a prize master, her hull patched to swim, and she follows her captain. */
function makePrize(world, d, p) {
  // what she was, to be again if her people retake her; her survivors go below as prisoners, under a guard of the captain's men
  const was = d.risen?.was || { ai: { ...d.ai, hove: false, struck: null }, faction: d.faction };
  const guard = clamp(Math.floor(p.ship.crew) - KEEP_CREW + 1, 0, GUARD_START);
  p.ship.crew -= guard;
  d.captive = { prisoners: Math.max(0, Math.round(d.crew)), guard, unrest: 0, warned: false, was };
  d.risen = null; d.keep = null; d.plundered = true;
  d.ai = { role: 'prize' };
  d.prizeOf = p.id;
  d.faction = p.ship.faction;
  d.outlawUntil = 0;
  d.aggro = null; d.lastHit = null;
  d.hull = Math.min(d.hull, PRIZE_HULL);
  d.fire = 0; d.wreck = null;
  d.crew = Math.max(3, Math.round(d.crewMax * PRIZE_CREW)); d.wounded = 0;
  d.weak = PRIZE_WEAK;
  d.held = true;
  d.anchored = false; d.anchorAt = null; d.club = null; d.drop = 0; d.cableOut = 0;
  world.emit({ t: 'info', ship: d.id, x: d.x, y: d.y });
}

/** A captain's prizes, in the order they follow her. */
export function prizesOf(world, p) {
  const out = [];
  for (const s of world.ships.values()) if (s.prizeOf === p.id && !s.sinking) out.push(s);
  return out.sort((x, y) => x.id - y.id);
}

/** Her prizes go: 'remove' takes them off the sea (she got out with them, or left); 'scuttle' sends them down. */
export function dismissFleet(world, p, how) {
  for (const s of prizesOf(world, p)) {
    if (how === 'scuttle') { s.held = false; s.prizeOf = null; s.ai = { role: 'prize', adrift: true }; s.founder(world.env); }
    else world.ships.delete(s.id);
  }
  p.wake = null;
}

/** A prize, firing what guns she can on whoever is fighting her captain or her. */
function prizeFire(world, s, L) {
  if (s.reloadPort > 0 && s.reloadStbd > 0) return;
  for (const o of world.shipsNear(s.x, s.y, 170)) {
    if (o === s || o === L || o.sinking || o.prizeOf) continue;
    const fighting = o.aggro?.by === L.id || o.aggro?.by === s.id || L.aggro?.by === o.id || s.aggro?.by === o.id;
    if (!fighting) continue;
    const dx = o.x - s.x, dy = o.y - s.y, fx = Math.cos(s.heading), fy = Math.sin(s.heading);
    const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx, side = Math.sign(ac) || 1;
    if (Math.abs(al) < s.half && s.reloadOf(side) <= 0) {
      s.ammo = Math.hypot(dx, dy) < 75 ? 'grape' : 'round';
      world.fireBroadsides(s, [side]);
      return;
    }
  }
}

// how a prize handles: she is moved by the World, but within what a ship could do
const FLEET_SETTLE = 1.5;             // seconds her station takes to settle where it moves to (3 in a fight)
const FLEET_ACCEL = 12;               // px/s² she gathers or loses way at most
const FLEET_BRAKE = 30;               // px/s² she can lose it, backing her sails to give way to a hull ahead
const GIVE_WAY_LOOK = [0, 0.8, 1.6];  // seconds ahead she looks for a hull coming across her bows
const FLEET_LEAD = 30;                // px/s past her captain's speed she makes, catching up
const FLEET_WAY = 8;                  // px/s she keeps on while she still has to go round to her station
const FLEET_NEAR = [15, 60];          // px from her station: nearer than the first she lies her captain's way, past the second she steers for it
// when her captain is fighting, her prizes stand off out of it rather than follow her into it
const THREAT_RANGE = 700;             // px about the captain an enemy counts
const THREAT_HIT = 20;                // seconds a blow on the captain or a prize keeps its giver an enemy
const THREAT_HOLD = 8;                // seconds after the last enemy goes before they fall in astern again
const STANDOFF = [260, 340];          // px off the captain, on the side away from her enemies
const STANDOFF_SPREAD = 0.55;         // radians between prizes standing off

const toward = (v, to, step) => v + clamp(to - v, -step, step);

/** The ships fighting a captain or her prizes, near her. */
function enemiesOf(world, L, line) {
  const ours = new Set([L.id, ...line.map((s) => s.id)]);
  const recent = (h) => h && world.t - h.t < THREAT_HIT;
  const out = [];
  for (const o of world.shipsNear(L.x, L.y, THREAT_RANGE)) {
    if (ours.has(o.id) || o.sinking || o.prizeOf || o.ai?.struck) continue;
    const fighting = (o.ai?.hunting && ours.has(o.ai.target))
      || (ours.has(o.aggro?.by) && recent(o.aggro))
      || (recent(L.lastHit) && L.lastHit.by === o.id)
      || line.some((s) => recent(s.lastHit) && s.lastHit.by === o.id);
    if (fighting) out.push(o);
  }
  const b = world.boardings.get(L.id);
  if (b && !out.includes(b.d)) out.push(b.d);
  return out;
}

/** Where a prize stands off while her captain fights: away from the enemy, clear of the land. */
function standoffPoint(world, L, foes, k, n, s) {
  let cx = 0, cy = 0;
  for (const o of foes) { cx += o.x; cy += o.y; }
  cx /= foes.length; cy /= foes.length;
  const away = Math.atan2(L.y - cy, L.x - cx);
  const r = k.stand ??= STANDOFF[0] + Math.random() * (STANDOFF[1] - STANDOFF[0]);
  const base = away + (k.slot - (n - 1) / 2) * STANDOFF_SPREAD;
  for (const da of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
    const x = L.x + Math.cos(base + da) * r, y = L.y + Math.sin(base + da) * r;
    if (world.chart.dist(x, y) >= KEEP_CLEAR) return [x, y];
  }
  return [s.x, s.y];          // nowhere clear: she lies where she is
}

/** The point her station is at in the line astern: back along her captain's wake and off to her side of it. */
function wakePoint(world, L, w, back, off) {
  // walk back along the wake; past its end, carry straight on astern the way it ran there
  let px = L.x, py = L.y, ux = Math.cos(L.heading), uy = Math.sin(L.heading), left = back;
  for (const [qx, qy] of w) {
    const seg = Math.hypot(qx - px, qy - py);
    if (seg < 1e-6) continue;
    ux = (px - qx) / seg; uy = (py - qy) / seg;
    if (seg >= left) { px -= ux * left; py -= uy * left; left = 0; break; }
    left -= seg; px = qx; py = qy;
  }
  const tx = px - ux * left, ty = py - uy * left;
  // off to her side of the wake; closer in where the land is near
  for (const f of [1, 0.5]) {
    const ox = tx - uy * off * f, oy = ty + ux * off * f;
    if (world.chart.dist(ox, oy) >= KEEP_CLEAR) return [ox, oy];
  }
  return [tx, ty];
}

/**
 * How fast and which way she must go to keep clear of the hulls about her, now
 * and as they will lie in a moment if both hold on: [speed cap, turn away].
 */
function giveWay(world, s, k) {
  let cap = Infinity, steer = 0;
  const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
  for (const o of world.shipsNear(s.x, s.y, 220)) {
    if (o === s || o.gone || (o.sinking && o.sunk > 10)) continue;
    const ox = Math.cos(o.heading) * o.speed - fx * s.speed, oy = Math.sin(o.heading) * o.speed - fy * s.speed;
    const len = s.half + o.half + 30, wide = s.info.beam + o.info.beam + 16;
    const theirs = Math.max(0, o.speed * (Math.cos(o.heading) * fx + Math.sin(o.heading) * fy));
    for (const t of GIVE_WAY_LOOK) {
      const dx = o.x - s.x + ox * t, dy = o.y - s.y + oy * t;
      const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;
      if (al <= 0 || al > len + 50 || Math.abs(ac) > wide) continue;
      // she comes up on her: no faster than the other ship makes the same way, slower the closer she is
      cap = Math.min(cap, theirs + Math.max(0, al - len) * 0.6);
      // turn away from her side of the other ship, holding to the side she chose while it is close to dead ahead
      if (Math.abs(ac) > wide * 0.25 || !k.side) k.side = ac >= 0 ? -1 : 1;
      steer += k.side * (1 - Math.abs(ac) / wide * 0.5) * (t ? 0.4 : 0.6);
      break;
    }
  }
  return [cap, clamp(steer, -0.8, 0.8)];
}

/**
 * How fast the trouble below grows in a prize, a second: the more prisoners (and
 * her own hands working her) to each guard, the further she is from her captain's guns, and the worse the
 * fight is going for her captain, the bolder they get.
 */
function unrestRate(s, L) {
  const c = s.captive;
  const odds = (c.prisoners + 0.5 * s.crew) / (1 + 2 * c.guard);        // her own hands, working her under the guard's eye, would join in
  const far = clamp((Math.hypot(s.x - L.x, s.y - L.y) - RISE_FAR[0]) / (RISE_FAR[1] - RISE_FAR[0]), 0, 1);
  const losing = clamp((1 - L.hull / 100) * 1.2 + (1 - L.crew / Math.max(1, L.crewMax)) * 0.8, 0, 1.5);
  return UNREST_RATE * odds * (0.25 + far) * (0.3 + losing);
}

/** The prisoners rise, overpower her guard and take her back: she runs from her captain. */
function rise(world, s, p) {
  const L = p.ship, c = s.captive;
  s.prizeOf = null; s.held = false; s.keep = null;
  s.faction = c.was.faction;
  s.crew = Math.max(1, Math.round(s.crew + c.prisoners));
  s.weak = 0.7;                                     // a beaten crew, short of arms
  s.ai = { ...c.was.ai, route: null, target: null, hunting: false, broke: null, struck: null, hove: false, rose: { from: L.id } };
  s.aggro = { by: L.id, t: world.t };
  s.risen = { from: p.id, was: c.was };
  s.captive = null;
  world.feed(L, null, `The prisoners have risen on the ${s.name}! ${c.guard ? `Her guard of ${c.guard} is overpowered and she` : 'She'} runs for it`, true);
  world.emit({ t: 'toast', to: p.id, text: `The ${s.name}'s prisoners have taken her back! Catch her and board her again before she gets away.` });
  world.emit({ t: 'rising', to: p.id, ship: s.id, x: s.x, y: s.y });
  world.emit({ t: 'info', ship: s.id, x: s.x, y: s.y });
}

/** A prize her people have retaken runs from her captain; far enough off, she has got clean away. */
function updateRisen(world) {
  for (const s of world.ships.values()) {
    if (!s.risen || s.sinking) continue;
    const p = world.players.get(s.risen.from), L = p?.ship;
    if (!L || p.inside || p.voyage?.done || !world.ships.has(L.id) || Math.hypot(s.x - L.x, s.y - L.y) > RISEN_GONE) {
      if (L && !L.sinking && world.ships.has(L.id)) world.feed(L, null, `The ${s.name} has got clean away`, true);
      world.ships.delete(s.id);
      continue;
    }
    s.aggro = { by: L.id, t: world.t };            // she keeps running from her
  }
}

/** A captain's orders for one of her prizes, from the inventory (src/client/inventory.js). */
export function prizeOrder(world, p, msg, say) {
  const L = p.ship, s = world.ships.get(Number(msg.id));
  if (!L || L.sinking || p.inside || !world.ships.has(L.id)) return say('You need a ship at sea');
  if (!s || s.prizeOf !== p.id || s.sinking) return say('She is not one of your prizes');
  const c = s.captive, near = Math.hypot(s.x - L.x, s.y - L.y) <= ALONGSIDE;
  if (msg.act === 'guard') {
    if (!near) return say(`Bring the ${s.name} within hail to send men across`);
    const n = Math.min(GUARD_STEP, GUARD_MAX - c.guard, Math.floor(L.crew) - KEEP_CREW);
    if (n <= 0) return say(c.guard >= GUARD_MAX ? 'She has all the guard she can berth' : 'You can’t spare the men');
    L.crew -= n; c.guard += n;
    say(`${n} men cross to the ${s.name} to guard her prisoners`);
  } else if (msg.act === 'recall') {
    if (!near) return say(`Bring the ${s.name} within hail to call men back`);
    const n = Math.min(GUARD_STEP, c.guard, Math.floor(L.crewMax - L.crew));
    if (n <= 0) return say(c.guard ? 'You have no room for them' : 'She has no guard to call back');
    L.crew += n; c.guard -= n;
    say(`${n} men come back from the ${s.name}`);
  } else if (msg.act === 'release') {
    if (!c.prisoners) return say('She holds no prisoners');
    say(`The ${s.name}'s ${c.prisoners === 1 ? 'prisoner is' : c.prisoners + ' prisoners are'} put over the side in her boats: no ransom, and fewer to rise`);
    c.prisoners = 0; c.unrest *= 0.4;
  } else if (msg.act === 'cargo') {
    if (!near) return say(`Bring the ${s.name} within hail to shift her cargo`);
    if (p.fleetFought) return say('Not in the middle of a fight');
    say(`Lie alongside the ${s.name}, hove to, and open her hold (I) to shift what you want`);
  } else if (msg.act === 'scuttle') {
    if (near) L.crew = Math.min(L.crewMax, L.crew + c.guard);       // her guard comes back in the boats
    say(`The ${s.name} is fired and scuttled${near && c.guard ? `; her guard comes back aboard` : ''}`);
    s.held = false; s.prizeOf = null; s.captive = null; s.ai = { role: 'prize', adrift: true };
    s.founder(world.env);
  }
}

/**
 * Each step: every prize keeps her place in the line astern of her captain,
 * following the wake she has sailed (so a prize goes round a headland, not
 * over it), catching up when she falls back. When her captain is fighting
 * they stand off on the far side of her from the enemy, and fall in astern
 * again a while after it is over. She is moved here rather than by her own
 * helm, but like a ship: her station moves smoothly, she gathers and loses way
 * gradually, turns only as fast as her way lets her, and gives way to hulls ahead.
 */
export function updateFleet(world, dt) {
  updateRisen(world);
  const lines = new Map();
  for (const s of world.ships.values()) {
    if (!s.prizeOf || s.sinking) continue;
    const p = world.players.get(s.prizeOf);
    if (!p) { world.ships.delete(s.id); continue; }
    if (!lines.has(p)) lines.set(p, []);
    lines.get(p).push(s);
  }
  for (const [p, line] of lines) {
    const L = p.ship;
    const away = p.inside || p.voyage?.done || !world.ships.has(L.id);
    if (L.sinking) {
      for (const s of line) world.feed(L, null, `The ${s.name}'s prize crew scuttles her`);
      dismissFleet(world, p, 'scuttle');
      continue;
    }
    if (away) { for (const s of line) s.speed *= Math.exp(-dt); continue; }
    // her wake: points WAKE_STEP apart, newest first
    const w = p.wake ||= [[L.x, L.y]];
    if (Math.hypot(L.x - w[0][0], L.y - w[0][1]) > 400) w.length = 0, w.push([L.x, L.y]);    // a new ship, or put somewhere else
    if (Math.hypot(L.x - w[0][0], L.y - w[0][1]) >= WAKE_STEP) { w.unshift([L.x, L.y]); if (w.length > WAKE_MAX) w.length = WAKE_MAX; }
    line.sort((x, y) => x.id - y.id);
    // is she fighting? The prizes stand off until a while after it ends
    const foes = enemiesOf(world, L, line);
    if (foes.length) p.fleetFight = world.t;
    const fighting = p.fleetFight !== undefined && world.t - p.fleetFight < THREAT_HOLD;
    if (!fighting && p.fleetFought) w.length = 1;     // the fight's wake is all loops: fall in straight astern of her
    if (fighting && !p.fleetFought) { p.fleetFrom = world.t; p.fleetRose = false; }
    p.fleetFought = fighting;
    let back = L.half;
    line.forEach((s, slot) => {
      // below decks: the prisoners grow bolder while she fights, and settle once it's over
      const c = s.captive;
      if (c) {
        if (foes.length && world.t - p.fleetFrom > RISE_GRACE && !p.fleetRose) c.unrest += unrestRate(s, L) * (0.6 + 0.8 * Math.random()) * dt;
        else c.unrest = Math.max(0, c.unrest - UNREST_CALM * dt);
        if (c.unrest >= UNREST_WARN && !c.warned) { c.warned = true; world.feed(L, null, `Trouble below decks on the ${s.name}: her prisoners are restless`, true); }
        if (c.unrest < UNREST_WARN * 0.6) c.warned = false;
        if (c.unrest >= 1) { p.fleetRose = true; rise(world, s, p); return; }
      }
      const k = s.keep ||= {
        back: KEEP_BACK[0] + Math.random() * (KEEP_BACK[1] - KEEP_BACK[0]),
        off: (Math.random() < 0.5 ? -1 : 1) * (KEEP_OFF[0] + Math.random() * (KEEP_OFF[1] - KEEP_OFF[0])),
        p1: Math.random() * TAU, p2: Math.random() * TAU, r1: 0.05 + Math.random() * 0.05, r2: 0.04 + Math.random() * 0.04,
      };
      k.slot = slot;
      back += s.half + k.back + KEEP_SWING[0] * Math.sin(world.t * k.r1 + k.p1);
      const off = k.off + KEEP_SWING[1] * Math.sin(world.t * k.r2 + k.p2);
      let [tx, ty] = fighting && foes.length ? standoffPoint(world, L, foes, k, line.length, s)
        : fighting && k.sx !== undefined ? [k.sx, k.sy]          // the enemy gone: she waits where she stood
        : wakePoint(world, L, w, back, off);
      back += s.half;
      // her station follows that point smoothly, so it never jumps when the wake folds back on itself
      if (k.sx === undefined || Math.hypot(tx - k.sx, ty - k.sy) > 900) { k.sx = tx; k.sy = ty; }
      const f = 1 - Math.exp(-dt / (fighting ? FLEET_SETTLE * 2 : FLEET_SETTLE));
      k.sx += (tx - k.sx) * f; k.sy += (ty - k.sy) * f;
      const dx = k.sx - s.x, dy = k.sy - s.y, d = Math.hypot(dx, dy);
      s.held = true;

      // the way she wants to go: for her station, and on it her captain's way (or as she lies, in a fight)
      const bearing = Math.atan2(dy, dx);
      const settled = fighting ? s.heading : L.heading;
      const behind = !fighting && d < 150 && Math.abs(wrap(bearing - L.heading)) > 1.6;     // she has run past it: let it come up to her
      const near = clamp((d - FLEET_NEAR[0]) / (FLEET_NEAR[1] - FLEET_NEAR[0]), 0, 1);
      const blend = behind ? 0 : near * near * (3 - 2 * near);
      let want = wrap(settled + wrap(bearing - settled) * blend);
      // the speed she wants: her captain's, more while she is behind her station, less while ahead of it
      const ahead = dx * Math.cos(s.heading) + dy * Math.sin(s.heading);
      const lead = fighting ? 0 : L.speed;
      let target = behind ? Math.max(0, lead - d * 0.3)
        : clamp(lead + ahead * 0.35, d > FLEET_NEAR[1] ? FLEET_WAY : 0, Math.max(L.speed, 12) + FLEET_LEAD);
      if (fighting && d < FLEET_NEAR[1]) target = Math.min(target, d * 0.15);      // on her station she lies to
      const [cap, bearAway] = giveWay(world, s, k);
      const steer = k.steer = toward(k.steer ?? 0, bearAway, 1.2 * dt);
      const giving = cap < target && cap < s.speed;
      target = Math.min(target, cap);
      want = wrap(want + steer);

      // she turns as a ship does: faster with way on, never on the spot
      const way = clamp(s.speed / SAIL_SPEED[2], 0, 1);
      const rate = (0.2 + 0.6 * way) * Math.max(1.1, s.stats.turn);
      const err = wrap(want - s.heading);
      const helm = clamp(err * 1.5 / rate, -1, 1);
      k.rud = toward(k.rud ?? 0, helm, 2.5 * dt);
      s.heading = wrap(s.heading + k.rud * rate * dt);
      s.rudder = k.rud;
      // and gathers and loses way gradually, so a blow from another hull carries her on
      s.speed = toward(s.speed, target, (giving ? FLEET_BRAKE : FLEET_ACCEL) * dt);
      s.sail = s.speed > 30 ? 2 : s.speed > 4 ? 1 : 0;
      prizeFire(world, s, L);
    });
  }
}

/** For the captain's own HUD: the fight she is in, the ship she could board, and her fleet. */
export function boardInfo(world, p) {
  const a = p.ship;
  const b = world.boardings.get(a.id);
  const fleet = prizesOf(world, p).map((s) => ({
    id: s.id, name: s.name, cls: s.cls, hull: Math.round(s.hull), cargo: Math.round(s.cargo), value: prizeValue(s),
    crew: Math.round(s.crew), prisoners: s.captive?.prisoners || 0, guard: s.captive?.guard || 0,
    unrest: Math.round((s.captive?.unrest || 0) * 20) / 20, dist: Math.round(Math.hypot(s.x - a.x, s.y - a.y) / 10) * 10,
  }));
  const risen = [];
  for (const s of world.ships.values()) if (s.risen?.from === p.id && !s.sinking) risen.push(s.id);
  const fleetInfo = { alongside: ALONGSIDE, fighting: !!p.fleetFought, risen };
  if (b) {
    return {
      prizes: fleet, fleetInfo,
      boarding: { name: b.d.name, ours: a.crew, theirs: b.d.crew, startOurs: b.startA, startTheirs: b.startD, round: b.round, edge: Math.round(hullEdge(a, b.d) * 100) / 100 },
    };
  }
  const t = !a.sinking && boardTarget(world, a);
  const target = t ? {
    id: t.ship.id, name: t.ship.name, block: t.block, ours: a.crew, theirs: t.ship.crew,
    // her odds, roughly, as the fight's sums see them now
    odds: Math.round(strength(a, hullEdge(a, t.ship), world) / Math.max(0.5, strength(t.ship, 1 / hullEdge(a, t.ship), world)) * 100) / 100,
    loot: plunderOf(t.ship),
  } : null;
  return { prizes: fleet, fleetInfo, target };
}
