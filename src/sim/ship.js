/**
 * A ship as the simulation sees it: how she sails, anchors, takes damage and
 * mends it. No drawing here: this runs on the server for every ship in the
 * world, and in the browser to predict the player's own ship between updates.
 *
 * World units are art pixels; x is east and y is south on the chart.
 */
import manifest from '../../assets/manifest.js';
import { performance } from './performance.js';
import { MASTS } from '../damage.js';
import { CLASSES, allowedAmmo, computeStats, defaultLoadout } from '../ships.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const approach = (v, to, step) => v + clamp(to - v, -step, step);
export const ease = (t) => t * t * (3 - 2 * t);

export const DT = 1 / 30;                // the simulation's fixed step, on the server and in prediction
export const SAIL_SPEED = [0, 24, 50];   // art px per second at each sail setting
export const SWITCH_DRAW = 0.5;   // of a reload: drawing a loaded broadside to load another shot (Ship.loadShot)
/**
 * What the stores a captain carries do once used (CONSUMABLES in src/sim/inventory.js):
 *   mend   seconds the hands are busy after fire buckets, a bolt of canvas, a surgeon's chest or a spare spar: one of
 *          those at a time (the hull repair kits have a cooldown of their own)
 *   douse  fire buckets: how much fire they put out at once, and for how long after the deck is so wet that a fire dies
 *          that much faster a second and new ones take less often
 *   canvas a bolt of canvas: points patched back into every sail still standing
 *   grog   a grog ration: for how long the guns load and the boarders fight that much better
 *   smoke  smoke pots: for how long she lies in smoke, and how much worse shot laid toward her from within range scatters
 *   tallow tallow paid down her sides: for how long her bottom is greased, how much faster she sails, how much quicker
 *          she gathers way, and what share of the way a turn costs her she still loses
 *   keg    a powder keg dropped astern (World.dropKeg): seconds before it is armed and can be set off by a hull touching
 *          it, seconds till its fuse burns down and it goes off by itself, seconds between kegs, how near a hull (art
 *          px) sets it off, and its burst: hull points (through any armor) and mean hands lost for the ship that
 *          touched it, the same for any within reach of it (art px, falling off with distance), and the chance of a fire
 */
export const STORE_USE = Object.freeze({
  mend: 8,
  douse: { out: 0.45, time: 20, trend: 0.02 },     // and new fires take WET_DECK as often (src/damage.js)
  canvas: 35,
  grog: { time: 30, reload: 1.2, board: 1.2 },
  smoke: { time: 15, scatter: 2.5, range: 650, cone: 0.6 },
  tallow: { time: 60, speed: 1.12, accel: 1.4, turnLoss: 0.5 },
  keg: { arm: 2.5, life: 40, every: 1.5, touch: 3, hull: 10, crew: 1.5, near: 2.5, nearCrew: 0.4, reach: 28, fire: 0.35, nearFire: 0.08 },
});
export const GRAVITY = 70;
export const ANCHOR_FALL = 0.35;         // seconds for the anchor to drop from its cathead to the water
export const ANCHOR_CAT = 1.2;           // seconds to cat it back up once it breaks out
export const SCOPE = 14;                 // art px of cable veered out once the anchor is down: a short scope, so she rides close to it
const WINDAGE = 0.6;                     // the wind's push on her bare masts and hull, art px/s²
const GROUND_DRAG = 1.5;                 // the drag of the cable on the bottom once she has lost her way
const CREEP = 2;                         // art px a second: slower than this, the cable no longer runs out
const HEAVE = 8;                         // art px a second the capstan brings it in at
const BRAKE = 14;                        // the drag of the cable running out round the bitts, and of the anchor biting
const CABLE_K = 6, CABLE_DAMP = 4;       // once it is all out it pulls like a stiff, damped spring
const SHIP_INERTIA = 280;                // the frigate's resistance to being swung round, against a mass of 1
const SPRING_TURN = 0.3;                // radians a second the helm swings her round her anchor, hard over, full crew, turn 1
const CLUB_SCOPE = 3;                    // art px of cable for an anchor turn: snubbed at once
export const SAIL_TIME = 2.2;            // seconds to set or take in a group of sails, every mast included
export const CARGO_PER_HOLD = 24;        // gold's worth of cargo per unit of a class's hold (ships.js)
export const CARGO_DRAG = 0.15;          // a full hold costs her this share of her speed, and she gathers way slower
export const JETTISON_TIME = 8;          // seconds for her people to heave a full hold over the side

/**
 * The rigs of a hull in the manifest: what can be shot through, which mast
 * carries it, where it stands and how much of her speed its canvas gives.
 */
export function rigsOf(art) {
  return Object.entries(manifest)
    .filter(([, m]) => m.parent === art)
    .map(([name, m]) => ({
      name, part: m.file.replace(/^.*_|\.png$/g, ''), kind: m.kind, along: m.along,
      mast: m.mast, drive: m.drive || 0, reach: m.reach || 0, group: m.group ?? 1,
    }));
}

/**
 * How much of the wind's push a ship gets by how far off the wind she points
 * is her polar (see ships.js): square-riggers make best way to windward about
 * 50 degrees off, a fore-and-aft sloop under 40. Head to wind any of them still
 * makes a little under half her speed, so she can always get home, but tacking is quicker.
 */
export const BEST_UPWIND = computeStats(defaultLoadout('frigate'), 5).bestUpwind;

export function pointOfSail(off, st) {
  const luff = st ? st.luff[1] : 0.6, best = st ? st.bestUpwind : BEST_UPWIND;
  if (off < luff + 0.2) return 'Head to wind';
  if (off < best + 0.14) return 'Close hauled ★';  // best way to windward
  if (off < best + 0.32) return 'Close hauled';
  if (off < 1.95) return 'Beam reach';
  if (off < 2.7) return 'Broad reach';
  return 'Running';
}

/**
 * The trade wind: from the east-north-east, as it blows across the Caribbean,
 * wandering round over a few minutes: about 30 degrees either way, in a swing of some five minutes (WIND_SWING, in
 * seconds per radian of its sine) with a smaller one of a minute and a half on it (WIND_GUST). `angle` is the way it
 * blows to.
 */
export const WIND_BASE = Math.atan2(0.37, -0.93);
export const WIND_SWING = 46, WIND_GUST = 15;
/** The wind at time t: angle is the way it blows towards. shift turns it all round (the debug order that puts it astern). */
export function windAt(t, out = {}, shift = 0) {
  out.angle = WIND_BASE + shift + 0.35 * Math.sin(t / WIND_SWING) + 0.15 * Math.sin(t / WIND_GUST + 1);
  out.x = Math.cos(out.angle); out.y = Math.sin(out.angle);
  return out;
}

let nextId = 1;

/** How fast a fire chars her: of the whole of her a second, with the fire at its height. A small fire out in a dozen seconds leaves a fifth of her scorched. */
export const CHAR_RATE = 0.15;
/** Hull points of damage to all of her showing burned: a ship repaired to sound has no scorch left on her. */
export const CHAR_HULL = 20;

export class Ship {
  /** loadout: { cls, battery, upgrades } (see ships.js), or just a class name for her standard fit. */
  constructor(loadout, x, y, heading, id = nextId++) {
    if (typeof loadout === 'string') loadout = defaultLoadout(loadout);
    const c = CLASSES[loadout.cls], art = manifest[c.art];
    this.id = id;
    this.loadout = { cls: loadout.cls, battery: loadout.battery, upgrades: loadout.upgrades.slice() };
    this.cls = loadout.cls;
    this.tex = c.art;
    this.info = art.hull;             // her size, rail heights and gun ports, from the art
    this.half = this.info.length / 2;
    this.stats = computeStats(this.loadout, this.info.guns.length);
    this.crewMax = this.stats.crewMax;
    this.hullScale = 100 / this.stats.hullMax;   // hull is kept as a share of her strength
    this.deckHands = this.info.length * this.info.beam * 0.1;   // a crowded deck: 60 on a frigate
    this.maxSpeed = this.stats.speed;
    this.reloadTime = this.stats.reload;   // seconds for a full crew to reload a broadside
    this.holdMax = this.stats.cargoSlots;
    this.guns = this.info.guns.slice();   // gun ports along each side, art px from the centre
    const cats = art.catheads || { starboard: [this.half - 8, -this.info.beam * 0.8, 8.5], port: [this.half - 8, this.info.beam * 0.8, 8.5] };
    this.mastBase = art.mastBase || { main: 13 };
    this.mastNames = MASTS.filter((m) => m in this.mastBase);   // the masts she has
    this.anchors = { starboard: { cat: cats.starboard, lost: false }, port: { cat: cats.port, lost: false } };
    this.rigs = rigsOf(c.art).map((r) => ({ ...r, hp: 100, felled: false }));
    // the jibs' stays run to the foremost mast, and go with it
    const fwd = this.rigs.filter((r) => r.kind !== 'flag').sort((a, b) => b.along - a.along)[0];
    this.jibMast = fwd ? fwd.mast : 'fore';
    this.faction = 'trade';
    this.name = c.name;
    this.owner = null;                // the player sailing her, if any
    this.itemCargoWeight = 0;
    this.cargo = 0;                   // gold's worth of plunder or trade goods in the hold
    this.refit(x, y, heading);
  }

  /** Put her back as new: sound hull, full crew, both anchors, at (x, y). */
  refit(x, y, heading) {
    Object.assign(this, {
      x, y, heading, speed: 0, slip: 0, spin: 0, rudder: 0, helm: 0, sail: 1,
      set: [1, 0], off: Math.PI / 2,
      anchored: false, drop: 0, cableOut: 0, anchorAt: null, bower: null, club: null, taut: 0,
      hull: 100, crew: this.crewMax, water: 0, leak: 0, sinking: false, sunk: 0, gone: false,
      boostLeft: 0, repairCooldown: 0, mendCooldown: 0, douseLeft: 0, grogLeft: 0, smokeLeft: 0, tallowLeft: 0, kegCooldown: 0,
      reloadPort: 0, reloadStbd: 0, reloadChase: 0, reloadMortar: 0, swivelT: 0, musketT: 0, ammo: 'round', aggro: null, sunkTime: 0,
      jettison: false, dumped: 0, dumpClock: 0,   // heaving cargo over the side (World.updateJettison)
      held: false,                                // moved by the World: boarding or keeping station (src/sim/boarding.js)
    });
    this.anchors.starboard.lost = this.anchors.port.lost = false;
    this.resetParts();
  }

  /** Everything that can be shot to pieces, sound again. */
  resetParts() {
    this.rudderHp = 100;              // legacy save field: no rudder damage
    this.pumpsHp = 100;               // legacy save field: no pump system
    this.fire = 0;                    // 0 none .. 1 the fire reaches the magazine
    this.charred = 0;                 // 0 sound .. 1 burned black all over: what a fire leaves on her, until it is repaired
    this.gunsUp = { [-1]: this.guns.map(() => true), [1]: this.guns.map(() => true) };
    this.remount = 0;                 // the gunner's progress getting a dismounted gun back on its carriage
    this.masts = Object.fromEntries(this.mastNames.map((m) => [m, 100]));
    this.felled = Object.fromEntries(this.mastNames.map((m) => [m, false]));
    this.wreck = null;                // a fallen mast dragging alongside
    this.exploded = false;
    this.wounded = 0; this.woundT = 0;    // hands the surgeon is patching up
    this.spares = this.stats.jury;        // spars for a jury mast
    this.juryT = 0;
    for (const r of this.rigs) { r.hp = 100; r.felled = false; }
  }

  get crewFrac() { return clamp(this.crew / Math.max(1, this.crewMax), 0, 1); }
  /** Crew efficiency governs loading, sail handling and the capstan, with a 25% floor. */
  get hands() { return this.performance.reload; }
  /** How fast the guns are loaded: the hands, and the better for a grog ration. */
  get loading() { return this.hands * (this.grogLeft > 0 ? STORE_USE.grog.reload : 1); }
  get performance() { return performance(this.rigging, this.crewFrac, this.laden * (this.stats.cargoDrag ?? 1)); }
  /** Seconds till the broadside on this side (+1 port, -1 starboard) is loaded; each side is loaded on its own. */
  // Legacy saves used one reload timer for both broadsides.
  get reload() { return Math.max(this.reloadPort, this.reloadStbd); }
  set reload(value) { this.reloadPort = value; this.reloadStbd = value; }
  reloadOf(side) { return side > 0 ? this.reloadPort : this.reloadStbd; }
  /**
   * Load another kind of shot: a broadside that is loaded has its charge drawn and the new shot rammed home, which
   * takes SWITCH_DRAW of a reload; one still loading takes the new shot in the time it has left. A powder hoist (a
   * fitting) sends the new shot up ready, so nothing is drawn.
   */
  loadShot(kind) {
    if (kind === this.ammo) return;
    if (!this.stats.hoist) for (const side of [-1, 1]) if (this.reloadOf(side) <= 0) this.setReload(side, SWITCH_DRAW * this.reloadTime);
    this.ammo = kind;
  }
  setReload(side, v) { if (side > 0) this.reloadPort = v; else this.reloadStbd = v; }
  gunsReady(side) { return this.gunsUp[side].filter(Boolean).length; }
  /** How much of her driving canvas is still whole. */
  get rigging() { const total = this.rigs.reduce((a, r) => a + r.drive, 0); return total ? clamp(this.rigs.reduce((a, r) => a + r.drive * r.hp / 100, 0) / total, 0, 1) : 1; }
  // Legacy flooding fields stay inert so existing saves/network snapshots remain readable.
  get canvasDrive() { return this.performance.speed; }
  get laden() { return clamp(((this.itemCargoWeight || 0) + this.cargo) / this.stats.cargoWeightMax, 0, 1); }
  get cargoDrag() { return this.performance.cargo; }
  get steering() { return this.performance.turn; }
  /** How fast a fire grows (above 0) or is being put out (below), a second. */
  fireTrend() { return 0.02 * this.fire * this.stats.fireRate - 0.0025 - 0.0175 * this.crewFrac - (this.douseLeft > 0 ? STORE_USE.douse.trend : 0); }
  /** How badly she needs the yard: 0 sound .. 1 a wreck. */
  get wear() {
    const guns = 1 - (this.gunsReady(-1) + this.gunsReady(1)) / (this.guns.length * 2);
    return clamp((100 - this.hull) / 100 * 0.5 + (1 - this.rigging) * 0.25 + (1 - this.crewFrac) * 0.2
      + guns * 0.05, 0, 1);
  }

  /** Where an anchor's cable leaves the ship, in the world (x, y, height above the deck's rise and fall). */
  catheadPoint(name = this.bower || 'starboard', lift = 0) {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), [al, ac, up] = this.anchors[name].cat;
    // slice +x is (sin, -cos) of the heading
    return [this.x + fx * al + fy * ac, this.y + fy * al - fx * ac, up + lift];
  }

  /** The anchor to use: the starboard bower if she still has it. */
  freeAnchor(prefer = 'starboard') {
    const other = prefer === 'starboard' ? 'port' : 'starboard';
    return !this.anchors[prefer].lost ? prefer : (!this.anchors[other].lost ? other : null);
  }

  /** Let go, or weigh. Returns a message for the captain if it can't be done. */
  toggleAnchor() {
    if (this.club || this.sinking) return null;
    if (this.anchored) { this.anchored = false; return null; }   // weigh
    if (!this.bower) {
      this.bower = this.freeAnchor();
      if (!this.bower) return 'No anchors left';
    }
    this.anchored = true;
    return null;
  }

  /**
   * Anchor turn: let go an anchor under way on a short cable. It bites at once,
   * holds the bow, and her way swings the stern round it, the harder the faster
   * she was going. Then the cable is cut and that anchor is left on the bottom.
   * The side of the anchor is the way she turns.
   */
  anchorTurn(dir) {
    if (this.anchored || this.bower || this.club || this.sinking) return null;
    if (this.speed < 6) return 'Need way on for an anchor turn';
    const name = this.freeAnchor(dir < 0 ? 'port' : 'starboard');
    if (!name) return 'No anchors left';
    const power = clamp(this.speed / 40, 0.25, 1);
    this.bower = name;
    this.anchored = true;
    this.club = { side: name === 'starboard' ? 1 : -1, target: 1.0 + 1.4 * power, power, turned: 0, t: 0 };
    return null;
  }

  /**
   * The cable pulls on the bow like a damped spring whenever it is taut, so a
   * ship that lets go under way runs on until the cable fetches up and surges
   * a little before settling. The wind pushes her back on the cable meanwhile.
   * Neither the cable nor the wind swings her round; only the helm does (springTurn).
   */
  rideToAnchor(dt, wind) {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), rx = -fy, ry = fx;
    let ax = wind.x * WINDAGE, ay = wind.y * WINDAGE;
    const [hx, hy] = this.catheadPoint();
    const dx = hx - this.anchorAt.x, dy = hy - this.anchorAt.y, d = Math.hypot(dx, dy);
    const ox = hx - this.x, oy = hy - this.y;             // the cathead, from the ship's centre
    const vx = fx * this.speed + rx * this.slip - this.spin * oy;
    const vy = fy * this.speed + ry * this.slip + this.spin * ox;
    const nx = d > 0.001 ? dx / d : 0, ny = d > 0.001 ? dy / d : 0;
    const out = vx * nx + vy * ny;                         // how fast the cathead moves away from the anchor
    // while there is cable still to veer, the ship's way runs it out against the brake; the wind
    // alone doesn't, so once she has lost her way the anchor holds her where she is
    const running = this.anchored && this.cableOut < SCOPE && d > this.cableOut && out > CREEP;
    if (running) this.cableOut = Math.min(SCOPE, d);
    const len = this.cableOut;
    this.taut = clamp((d - len * 0.75) / (len * 0.25 + 1), 0, 1);
    if (d >= len && d > 0.001) {
      const tension = running ? (out > 0 ? BRAKE : 0) : Math.max(0, CABLE_K * (d - len) + CABLE_DAMP * out);
      const Fx = -nx * tension, Fy = -ny * tension;
      ax += Fx; ay += Fy;
    }
    this.speed += (ax * fx + ay * fy) * dt;
    this.slip += (ax * rx + ay * ry) * dt;
    // once she has lost her way, the cable lying along the bottom drags on her, so the wind only eases her back slowly
    if (Math.hypot(this.speed, this.slip) < CREEP) { const k = Math.exp(-dt * GROUND_DRAG); this.speed *= k; this.slip *= k; }
    this.spin = 0;
  }

  /**
   * At anchor the helm swings her round it, as her people would heave her round
   * with a spring on the cable: the bow stays where the cable holds it and the
   * stern swings, so she can bring her broadside to bear without weighing.
   * Slower than steering under way, and slower still short of hands.
   */
  springTurn(dt) {
    const turn = this.rudder * SPRING_TURN * Math.sqrt(this.stats.turn) * this.hands * dt;
    if (!turn) return;
    const [bx, by] = this.catheadPoint();
    this.heading = wrap(this.heading + turn);
    const [ax, ay] = this.catheadPoint();
    this.x += bx - ax; this.y += by - ay;
  }

  /** The end of an anchor turn: cut the cable and leave the anchor on the bottom. */
  cutCable(env) {
    const [hx, hy] = this.catheadPoint();
    env.emit?.({ t: 'splash', x: hx, y: hy });
    env.tell?.(this, 'toast', `${this.bower === 'starboard' ? 'Starboard' : 'Port'} anchor cut away`);
    this.anchors[this.bower].lost = true;
    this.spin *= 0.25;                                   // let go of the bow, the swing dies away
    this.anchorAt = null; this.anchored = false; this.bower = null; this.club = null;
    this.drop = 0; this.cableOut = 0;
  }

  /** Hull alone determines death. Fire and limited repairs advance on the server. */
  damage(dt, env) {
    if (this.gone) return;
    if (!this.sinking) {
      this.water = 0; this.leak = 0; this.rudderHp = 100; this.pumpsHp = 100;
      if (this.hull <= 0) { this.founder(env); return; }
      this.sunk = this.stats.draft;
      this.burn(dt, env);
      if (this.hull <= 0) { this.founder(env); return; }
      this.repair(dt, env);
    } else {
      this.sunk += (1.5 + this.sunk * 0.4) * dt;
      this.speed *= Math.exp(-dt * 1.5);
      if (this.sunk > 40) this.gone = true;
    }
  }

  founder(env) {
    if (this.sinking) return;
    this.sinking = true; this.hull = 0; this.water = 0;
    env.tell?.(this, 'toast', 'She’s going down!');
    env.emit?.({ t: 'sinking', ship: this.id, x: this.x, y: this.y });
    env.onSinking?.(this);
  }

  /**
   * A fire spreads unless enough hands fight it. A full crew puts out a small
   * one in a dozen seconds; a big one, or a fire in a ship that has lost most
   * of her people, keeps growing. If it reaches the magazine she blows up.
   */
  burn(dt, env) {
    // her burned timber shows until it is repaired: no more of it than the damage she still carries
    this.charred = Math.max(0, Math.min(this.charred || 0, (100 - this.hull) / CHAR_HULL));
    if (this.fire <= 0) return;
    this.charred = Math.min(1, this.charred + this.fire * CHAR_RATE * dt);
    this.fire += this.fireTrend() * dt;
    this.hull = Math.max(0, this.hull - 1.0 * this.fire * this.hullScale * dt);
    if (Math.random() < this.fire * 0.08 * dt) this.crew = Math.max(0, this.crew - 1);
    if (this.fire <= 0) {
      this.fire = 0;
      env.feed?.(this, this, 'Fire out');
    } else if (this.fire >= 1) {
      env.explode?.(this);
    }
  }

  /** Limited at-sea repairs: guns, fitted sailmaker/spars and slow surgeon recovery. */
  repair(dt, env) {
    const st = this.stats, w = this.hands * st.repair;
    if (this.gunsReady(-1) + this.gunsReady(1) < this.guns.length * 2) {
      this.remount += dt * w / 18;
      if (this.remount >= 1) {
        this.remount = 0;
        const side = this.gunsReady(-1) <= this.gunsReady(1) ? -1 : 1;
        const i = this.gunsUp[side].indexOf(false);
        if (i >= 0) { this.gunsUp[side][i] = true; env.feed?.(this, this, 'Gun remounted'); }
      }
    }
    if (this.wreck) {
      this.wreck.t += dt * w;
      if (this.wreck.t > 8) { this.wreck = null; env.feed?.(this, this, 'Wreckage cut away'); }
    }
    // a sailmaker patches shot-through canvas, though not as good as new
    const cap = 70 + (st.sailmakerCap || 0);         // spare canvas (a part) patches them nearer whole
    if (st.sailmaker) for (const r of this.rigs) if (!r.felled && r.hp < cap) r.hp = Math.min(cap, r.hp + 0.8 * (st.sailmakerRate ?? 1) * w * dt);
    // with spare spars aboard, a jury mast goes up where one was shot away, once the wreck is clear
    const down = st.jury > 0 && this.spares > 0 && !this.wreck && this.mastNames.find((m) => this.felled[m]);
    if (down) {
      this.juryT += dt * w;
      if (this.juryT > 25 * (st.juryTime ?? 1)) {
        this.juryT = 0; this.spares--;
        this.felled[down] = false; this.masts[down] = 35;
        for (const r of this.rigs) if (r.mast === down) { r.felled = false; r.hp = 30; }
        env.feed?.(this, this, 'Jury mast rigged');
      }
    }
    // a surgeon sends the wounded back to their guns one at a time; without one they lie below till she makes port
    // (or a surgeon's chest is opened: src/sim/inventory.js)
    if (this.wounded > 0 && st.surgeon > 0) {
      this.woundT += dt * (1 - this.fire);
      if (this.woundT > 45 * (st.woundTime ?? 1)) { this.woundT = 0; this.wounded--; this.crew = Math.min(this.crewMax, this.crew + 1); }
    }
  }

  /**
   * One step of sailing. env: { wind, chart, cays, emit, tell, feed, explode, ... };
   * the hooks are only there on the server. With `predict` set (the browser
   * guessing ahead for its own ship) nothing random happens: the damage is
   * left as the server last said.
   */
  step(dt, env, predict = false) {
    if (this.gone) return;
    const wind = env.wind;
    // battle sail sets group A, full sail adds group B; each runs out over SAIL_TIME
    const want = [this.sail >= 1 ? 1 : 0, this.sail >= 2 ? 1 : 0];
    for (let i = 0; i < 2; i++) {
      const step = dt / (SAIL_TIME * this.stats.sailTime) * this.hands * this.stats.handling;
      this.set[i] = want[i] > this.set[i] ? Math.min(want[i], this.set[i] + step) : Math.max(want[i], this.set[i] - step);
    }
    // the anchor falls, its cable is veered out, and weighing heaves it in
    if (this.anchored) {
      if (!this.anchorAt) {
        this.drop = Math.min(1, this.drop + dt / (this.club ? ANCHOR_FALL * 0.5 : ANCHOR_FALL));
        if (this.drop >= 1) {
          const [hx, hy] = this.catheadPoint();
          this.anchorAt = { x: hx, y: hy };                 // it hits the water here and goes to the bottom
          this.cableOut = this.club ? CLUB_SCOPE : 2;
          env.emit?.({ t: 'splash', x: hx, y: hy });
        }
      }
    } else if (this.anchorAt) {
      this.cableOut -= HEAVE * this.hands * this.stats.handling * dt;
      if (this.cableOut <= 2) {
        this.anchorAt = null;                                // broken out: up it comes
        this.cableOut = 0;
        const [hx, hy] = this.catheadPoint();
        env.emit?.({ t: 'splash', x: hx, y: hy });
      }
    } else {
      this.drop = Math.max(0, this.drop - dt / ANCHOR_CAT);
      if (this.drop <= 0) this.bower = null;               // catted and fished: stowed
    }
    const moored = !!this.anchorAt;
    const club = this.club && this.anchorAt ? this.club : null;

    this.off = Math.PI - Math.abs(wrap(wind.angle - this.heading));
    // the wind only drives the canvas that is set, and only as well as the point of sail allows;
    // at anchor the crew lets the sheets fly and she carries on with what way she has
    // sails, crew and cargo share one capped performance penalty
    this.boostLeft = Math.max(0, (this.boostLeft || 0) - dt);
    this.repairCooldown = Math.max(0, (this.repairCooldown || 0) - dt);
    for (const k of ['mendCooldown', 'douseLeft', 'grogLeft', 'smokeLeft', 'tallowLeft', 'kegCooldown']) this[k] = Math.max(0, (this[k] || 0) - dt);
    const sailing = [ease(this.set[0]), ease(this.set[1])];
    const drive = (SAIL_SPEED[1] * sailing[0] + (SAIL_SPEED[2] - SAIL_SPEED[1]) * sailing[1])
      * this.performance.speed * (this.sinking ? 0 : 1);
    // held: the World moves her itself, lashed alongside in a boarding or keeping station as a prize (src/sim/boarding.js)
    if (this.held) { /* speed and heading are set for her */ }
    else if (moored) this.speed *= Math.exp(-dt * (club ? 1.4 : 1.0));
    else {
      const greased = this.tallowLeft > 0 ? STORE_USE.tallow : null;     // tallow paid down her sides (a consumable)
      const target = drive * (this.boostLeft > 0 ? 1.25 : 1) * (greased ? greased.speed : 1) * this.maxSpeed * this.stats.polar(this.off);
      // a light ship gathers way and loses it quicker than a heavy one, and a full hold makes her heavier
      const k = Math.pow(this.stats.inertia * (1 + 0.5 * this.laden * (this.stats.cargoDrag ?? 1)), -0.35) * this.performance.acceleration * (greased ? greased.accel : 1);
      this.speed += (target - this.speed) * (1 - Math.exp(-dt * k * (target > this.speed ? 0.55 * this.stats.accelerationMod : 0.4)));
    }
    this.rudder += (this.helm - this.rudder) * (1 - Math.exp(-dt * 3.5 * this.stats.helmResponse));
    const way = clamp(this.speed / (SAIL_SPEED[2] * this.performance.speed), 0, 1);
    // the rudder steers her while she has way and nothing holds her; once the anchor is down the helm swings her round it instead (below)
    if (!this.held && !(moored && !this.club)) this.heading += this.rudder * (0.16 + 0.5 * way) * this.stats.turn * this.steering * dt;
    this.speed *= 1 - 0.1 * Math.abs(this.rudder) * this.steering * (this.tallowLeft > 0 ? STORE_USE.tallow.turnLoss : 1) * dt;
    // the keel resists sliding sideways, the water resists swinging round
    this.slip *= Math.exp(-dt * 1.5);
    this.spin *= Math.exp(-dt * 0.8);
    if (club) {
      // the anchor holds the bow and she swings round it
      club.t += dt;
      this.taut = 1;
      this.spin = approach(this.spin, club.side * (0.9 + 1.3 * club.power), 5 * dt);
      const [bx, by] = this.catheadPoint();
      this.heading += this.spin * dt;
      club.turned += Math.abs(this.spin * dt);
      const [ax2, ay2] = this.catheadPoint();
      this.x += (bx - ax2) * 0.85; this.y += (by - ay2) * 0.85;
      if (club.turned >= club.target || club.t > 3.5) this.cutCable(env);
    } else {
      if (moored) { this.rideToAnchor(dt, wind); if (!this.held && !this.sinking) this.springTurn(dt); }
      this.heading += this.spin * dt;
    }
    this.heading = wrap(this.heading);
    const fx0 = Math.cos(this.heading), fy0 = Math.sin(this.heading);
    this.x += (fx0 * this.speed - fy0 * this.slip) * dt;
    this.y += (fy0 * this.speed + fx0 * this.slip) * dt;
    if (!predict) this.damage(dt, env);
    this.reloadPort = Math.max(0, this.reloadPort - dt * this.loading);
    this.reloadStbd = Math.max(0, this.reloadStbd - dt * this.loading);
    this.reloadChase = Math.max(0, this.reloadChase - dt * this.loading);
    this.reloadMortar = Math.max(0, this.reloadMortar - dt * this.loading);
    if (!this.sinking) ground(this, env);
  }

  /** What the player's own browser needs to predict her: everything that moves her. */
  state() {
    return {
      statsVersion: 2, masts: {...this.masts}, juryT:this.juryT, woundT:this.woundT, remount:this.remount,
      lastHit: this.lastHit ? { ...this.lastHit } : null,
      boostLeft: this.boostLeft || 0, repairCooldown: this.repairCooldown || 0,
      mendCooldown: this.mendCooldown || 0, douseLeft: this.douseLeft || 0, grogLeft: this.grogLeft || 0, smokeLeft: this.smokeLeft || 0, tallowLeft: this.tallowLeft || 0, kegCooldown: this.kegCooldown || 0,
      id: this.id, x: this.x, y: this.y, heading: this.heading, speed: this.speed, slip: this.slip, spin: this.spin,
      rudder: this.rudder, sail: this.sail, set: this.set.slice(), anchored: this.anchored, drop: this.drop,
      cableOut: this.cableOut, anchorAt: this.anchorAt && { ...this.anchorAt }, bower: this.bower,
      club: this.club && { ...this.club }, taut: this.taut,
      lost: [this.anchors.starboard.lost, this.anchors.port.lost],
      sailHealth: this.rigging, itemCargoWeight: this.itemCargoWeight, hull: this.hull, crew: this.crew, crewMax: this.crewMax, water: 0, leak: 0, sinking: this.sinking, sunk: this.sunk,
      fire: this.fire, charred: this.charred, rudderHp: 100, pumpsHp: 100, reloadPort: this.reloadPort, reloadStbd: this.reloadStbd, ammo: this.ammo,
      gunsUp: [this.gunsUp[-1].slice(), this.gunsUp[1].slice()], rigHp: this.rigs.map((r) => r.hp),
      felled: MASTS.map((m) => !!this.felled[m]), rigDown: this.rigs.map((r) => !!r.felled), wreck: this.wreck && { ...this.wreck },
      cargo: this.cargo, holdMax: this.holdMax, jettison: this.jettison, faction: this.faction, cls: this.cls, loadout: this.loadout,
      reloadChase: this.reloadChase, reloadMortar: this.reloadMortar, wounded: this.wounded, spares: this.spares, held: !!this.held,
    };
  }

  setState(s) {
    if (s.reload !== undefined && s.reloadPort === undefined && s.reloadStbd === undefined) this.reload = s.reload;
    this.lastHit = s.lastHit ? { ...s.lastHit } : null;
    if (s.masts) this.masts = {...s.masts};
    for (const k of ['juryT','woundT','remount']) if (s[k] !== undefined) this[k]=s[k];
    for (const k of ['boostLeft', 'repairCooldown', 'mendCooldown', 'douseLeft', 'grogLeft', 'smokeLeft', 'tallowLeft', 'kegCooldown', 'x', 'y', 'heading', 'speed', 'slip', 'spin', 'rudder', 'sail', 'anchored', 'drop', 'cableOut', 'bower', 'taut',
      'itemCargoWeight', 'hull', 'crew', 'crewMax', 'sinking', 'sunk', 'fire', 'charred', 'reloadPort', 'reloadStbd', 'ammo', 'cargo', 'jettison', 'faction',
      'reloadChase', 'reloadMortar', 'wounded', 'spares', 'held']) if (s[k] !== undefined) this[k] = s[k];
    if (!allowedAmmo(this.loadout.battery).includes(this.ammo)) this.ammo = 'round';
    this.set = s.set.slice();
    this.anchorAt = s.anchorAt && { ...s.anchorAt };
    this.club = s.club && { ...s.club };
    this.anchors.starboard.lost = s.lost[0]; this.anchors.port.lost = s.lost[1];
    this.gunsUp[-1] = s.gunsUp[0].slice(); this.gunsUp[1] = s.gunsUp[1].slice();
    this.water = 0; this.leak = 0; this.rudderHp = 100; this.pumpsHp = 100;
    this.itemCargoWeight = Math.max(0, this.itemCargoWeight || 0);
    if (!s.statsVersion) {
      this.reloadPort *= this.hands; this.reloadStbd *= this.hands; this.reloadChase *= this.hands;
    }
    s.rigHp.forEach((hp, i) => { this.rigs[i].hp = hp; });
    MASTS.forEach((m, i) => { if (m in this.felled) this.felled[m] = s.felled[i]; });
    for (const r of this.rigs) r.felled = !!this.felled[r.mast];
    this.wreck = s.wreck && { ...s.wreck };
  }
}

/** Keep her off the land and the cays: she grinds along the shore rather than through it. */
export function ground(ship, env) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading), end = ship.half - 7;
  const r = ship.info.beam * 0.8 + 1;
  for (const off of [-end, 0, end]) {
    let px = ship.x + fx * off, py = ship.y + fy * off;
    if (env.chart) {
      const d = env.chart.dist(px, py), min = r;
      if (d < min) {
        const [nx, ny] = env.chart.normal(px, py);
        ship.x += nx * (min - d); ship.y += ny * (min - d);
        px += nx * (min - d); py += ny * (min - d);
        ship.speed *= 0.9;
        ship.heading += Math.sign(fx * ny - fy * nx || 1) * off * 0.0006;   // slide off rather than stick
      }
    }
    if (env.cays) {
      for (const o of env.cays.near(px, py)) {
        const dx = px - o.x, dy = py - o.y, d = Math.hypot(dx, dy), min = o.r + r - 1;
        if (d < min && d > 0.001) {
          ship.x += dx / d * (min - d);
          ship.y += dy / d * (min - d);
          ship.speed *= 0.9;
          ship.heading += Math.sign(fx * dy - fy * dx || 1) * off * 0.0006;
        }
      }
    }
  }
}
