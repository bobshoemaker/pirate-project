/**
 * A ship as the simulation sees it: how she sails, anchors, takes damage and
 * mends it. No drawing here: this runs on the server for every ship in the
 * world, and in the browser to predict the player's own ship between updates.
 *
 * World units are art pixels; x is east and y is south on the chart.
 */
import manifest from '../../assets/manifest.js';
import { MASTS, MAST_OF } from '../damage.js';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const approach = (v, to, step) => v + clamp(to - v, -step, step);
export const ease = (t) => t * t * (3 - 2 * t);

export const DT = 1 / 30;                // the simulation's fixed step, on the server and in prediction
export const SAIL_SPEED = [0, 24, 50];   // art px per second at each sail setting
export const GRAVITY = 70;
export const ANCHOR_FALL = 0.35;         // seconds for the anchor to drop from its cathead to the water
export const ANCHOR_CAT = 1.2;           // seconds to cat it back up once it breaks out
export const SCOPE = 34;                 // art px of cable veered out once the anchor is down
const VEER = 9;                          // art px a second the crew pays it out at, even with no strain on it
const HEAVE = 8;                         // art px a second the capstan brings it in at
const BRAKE = 4;                         // the drag of the cable running out round the bitts
const CABLE_K = 6, CABLE_DAMP = 4;       // once it is all out it pulls like a stiff, damped spring
const SHIP_INERTIA = 280;                // resistance to being swung round, against a mass of 1
const CLUB_SCOPE = 3;                    // art px of cable for an anchor turn: snubbed at once
// how much each mast's canvas counts towards her speed
export const RIG_DRIVE = { fore: 0.3, main: 0.4, mizzen: 0.15, spanker: 0.15, pennant: 0 };
export const SAIL_TIME = 2.2;            // seconds to set or take in a group of sails, every mast included

/**
 * The kinds of ship. `tex` is the hull in the asset manifest (its rigs come
 * with it); the rest is how she is armed, manned and handled.
 */
export const CLASSES = {
  sloop:    { name: 'Brig',          tex: 'ship',     guns: [-8.7, -3.7, 1.3, 6.3, 11.3], crew: 60, maxSpeed: 1,    reloadTime: 3,   hold: 600 },
  frigate:  { name: 'Navy brig',     tex: 'ship',     guns: [-8.7, -3.7, 1.3, 6.3, 11.3], crew: 80, maxSpeed: 0.96, reloadTime: 2.6, hold: 300 },
  raider:   { name: 'Pirate brig',   tex: 'ship',     guns: [-8.7, -3.7, 1.3, 6.3, 11.3], crew: 70, maxSpeed: 0.98, reloadTime: 3,   hold: 600 },
  merchant: { name: 'Merchantman',   tex: 'merchant', guns: [-3.7, 1.3, 6.3],             crew: 40, maxSpeed: 0.62, reloadTime: 4.5, hold: 1200 },
};

/** The rigs of a hull in the manifest: what can be shot through, and where it stands. */
export function rigsOf(tex) {
  return Object.entries(manifest)
    .filter(([, m]) => m.parent === tex)
    .map(([name, m]) => ({ name, part: m.file.replace(/^.*_|\.png$/g, ''), kind: m.kind, along: m.along }));
}

/**
 * How much of the wind's push the ship gets, by how far off the wind it points
 * (0 = straight into it, PI = straight before it). Best on a reach, a little
 * slower dead downwind. Head to wind she still makes slow headway (a quarter of
 * her speed), so she can always get home; but close hauled, about 55 to 60
 * degrees off, she makes good a quarter more towards the wind than that, so
 * tacking upwind in a zig-zag gets there sooner.
 */
export const BEST_UPWIND = 0.98;         // the angle off the wind that makes best way towards it
export function polar(off) {
  if (off < 0.6) return 0.24;
  if (off < 0.85) return 0.24 + (0.45 - 0.24) * smoothstep(0.6, 0.85, off);
  if (off < 1.25) return 0.45 + (0.75 - 0.45) * (off - 0.85) / 0.4;
  if (off < 1.85) return 0.75 + 0.25 * (off - 1.25) / 0.6;
  if (off < 2.4) return 1;
  return 1 - 0.15 * (off - 2.4) / (Math.PI - 2.4);
}

export function pointOfSail(off) {
  if (off < 0.8) return 'Head to wind';
  if (off < 1.12) return 'Close hauled ★';  // best way to windward
  if (off < 1.3) return 'Close hauled';
  if (off < 1.95) return 'Beam reach';
  if (off < 2.7) return 'Broad reach';
  return 'Running';
}

/**
 * The trade wind: from the east-north-east, as it blows across the Caribbean,
 * wandering slowly round over a few minutes. `angle` is the way it blows to.
 */
export const WIND_BASE = Math.atan2(0.37, -0.93);
export function windAt(t, out = {}) {
  out.angle = WIND_BASE + 0.35 * Math.sin(t / 70) + 0.15 * Math.sin(t / 23 + 1);
  out.x = Math.cos(out.angle); out.y = Math.sin(out.angle);
  return out;
}

let nextId = 1;

export class Ship {
  constructor(cls, x, y, heading, id = nextId++) {
    const c = CLASSES[cls];
    this.id = id;
    this.cls = cls;
    this.tex = c.tex;
    this.crewMax = c.crew;
    this.maxSpeed = c.maxSpeed;
    this.reloadTime = c.reloadTime;   // seconds for a full crew to reload a broadside
    this.holdMax = c.hold;
    this.guns = c.guns.slice();       // gun ports along each side, art px from the centre
    const cats = manifest[c.tex].catheads || { starboard: [23, -7.75, 8.5], port: [23, 7.75, 8.5] };
    this.mastBase = manifest[c.tex].mastBase || { fore: 17, main: 13, mizzen: 19 };
    this.anchors = { starboard: { cat: cats.starboard, lost: false }, port: { cat: cats.port, lost: false } };
    this.rigs = rigsOf(c.tex).map((r) => ({ ...r, hp: 100, felled: false }));
    this.faction = 'trade';
    this.name = c.name;
    this.owner = null;                // the player sailing her, if any
    this.cargo = 0;                   // pieces of eight of plunder or trade goods in the hold
    this.refit(x, y, heading);
  }

  /** Put her back as new: sound hull, full crew, both anchors, at (x, y). */
  refit(x, y, heading) {
    Object.assign(this, {
      x, y, heading, speed: 0, slip: 0, spin: 0, rudder: 0, helm: 0, sail: 1,
      set: [1, 0], off: Math.PI / 2,
      anchored: false, drop: 0, cableOut: 0, anchorAt: null, bower: null, club: null, taut: 0,
      hull: 100, crew: this.crewMax, water: 0, leak: 0, sinking: false, sunk: 0, gone: false,
      reload: 0, ammo: 'round', aggro: null, sunkTime: 0,
    });
    this.anchors.starboard.lost = this.anchors.port.lost = false;
    this.resetParts();
  }

  /** Everything that can be shot to pieces, sound again. */
  resetParts() {
    this.rudderHp = 100;              // a damaged rudder answers the helm slowly
    this.pumpsHp = 100;               // smashed pumps clear the hold slowly
    this.fire = 0;                    // 0 none .. 1 the fire reaches the magazine
    this.gunsUp = { [-1]: this.guns.map(() => true), [1]: this.guns.map(() => true) };
    this.remount = 0;                 // the gunner's progress getting a dismounted gun back on its carriage
    this.masts = { fore: 100, main: 100, mizzen: 100 };
    this.felled = { fore: false, main: false, mizzen: false };
    this.wreck = null;                // a fallen mast dragging alongside
    this.exploded = false;
    for (const r of this.rigs) { r.hp = 100; r.felled = false; }
  }

  get crewFrac() { return this.crew / this.crewMax; }
  /** How well her people work the ship: sails, guns, pumps and capstan all go slower with fewer hands, and with a fire to fight. */
  get hands() { return (0.35 + 0.65 * this.crewFrac) * (1 - 0.3 * this.fire); }
  gunsReady(side) { return this.gunsUp[side].filter(Boolean).length; }
  /** How much of her driving canvas is still whole. */
  get rigging() { return this.rigs.reduce((a, r) => a + (RIG_DRIVE[r.part] || 0) * r.hp / 100, 0); }
  /** How badly she needs the yard: 0 sound .. 1 a wreck. */
  get wear() {
    const guns = 1 - (this.gunsReady(-1) + this.gunsReady(1)) / (this.guns.length * 2);
    return clamp((100 - this.hull) / 100 * 0.4 + (1 - this.rigging) * 0.25 + (1 - this.crewFrac) * 0.2
      + (200 - this.rudderHp - this.pumpsHp) / 200 * 0.1 + guns * 0.05, 0, 1);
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
   * ship that lets go under way runs on until the cable fetches up, is snubbed
   * round by it, and swings and surges a while before settling to lie head to
   * wind. The wind pushes her back on the cable meanwhile.
   */
  rideToAnchor(dt, wind) {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), rx = -fy, ry = fx;
    let ax = wind.x * 1.2, ay = wind.y * 1.2;
    const [hx, hy] = this.catheadPoint();
    const dx = hx - this.anchorAt.x, dy = hy - this.anchorAt.y, d = Math.hypot(dx, dy);
    // while there is cable still to veer, the ship's way runs it out against the brake
    const running = this.anchored && this.cableOut < SCOPE && d > this.cableOut;
    if (running) this.cableOut = Math.min(SCOPE, d);
    const len = this.cableOut;
    this.taut = clamp((d - len * 0.75) / (len * 0.25 + 1), 0, 1);
    if (d >= len && d > 0.001) {
      const nx = dx / d, ny = dy / d;
      const ox = hx - this.x, oy = hy - this.y;           // the cathead, from the ship's centre
      const vx = fx * this.speed + rx * this.slip - this.spin * oy;
      const vy = fy * this.speed + ry * this.slip + this.spin * ox;
      const out = vx * nx + vy * ny;                       // how fast the cathead moves away from the anchor
      const tension = running ? (out > 0 ? BRAKE : 0) : Math.max(0, CABLE_K * (d - len) + CABLE_DAMP * out);
      const Fx = -nx * tension, Fy = -ny * tension;
      ax += Fx; ay += Fy;
      this.spin += (ox * Fy - oy * Fx) / SHIP_INERTIA * dt;
    }
    this.speed += (ax * fx + ay * fy) * dt;
    this.slip += (ax * rx + ay * ry) * dt;
    // the wind on the mizzen and spanker pushes the stern away, turning her head to wind
    this.spin -= Math.sin(wrap(wind.angle - this.heading)) * 0.08 * dt;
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

  /** Leaks, pumps, fire and the carpenter; a hold full of water and she goes down. Server only: it rolls dice. */
  damage(dt, env) {
    if (this.gone) return;
    if (!this.sinking) {
      const weak = this.hull < 25 ? (25 - this.hull) * 0.03 : 0;   // a shattered hull lets the sea in everywhere
      this.water += (this.leak + weak) * dt;
      this.water = Math.max(0, this.water - 1.6 * this.crewFrac * (0.25 + 0.75 * this.pumpsHp / 100) * dt);   // the pumps
      this.leak = Math.max(0, this.leak - 0.012 * this.crewFrac * dt); // the carpenter plugging shot holes
      if (this.crew <= 0) this.water += 0.5 * dt;                       // no one left to work her
      if (this.water >= 100) this.founder(env);
      else this.sunk = this.water / 100 * 1.5;                         // she settles as she fills
      this.burn(dt, env);
      this.repair(dt, env);
    } else {
      this.sunk += (1.5 + this.sunk * 0.4) * dt;
      this.speed *= Math.exp(-dt * 1.5);
      if (this.sunk > 40) this.gone = true;
    }
  }

  founder(env) {
    if (this.sinking) return;
    this.sinking = true; this.water = 100;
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
    if (this.fire <= 0) return;
    this.fire += (0.02 * this.fire - 0.0025 - 0.0175 * this.crewFrac) * dt;
    this.hull = Math.max(0, this.hull - 1.0 * this.fire * dt);
    if (Math.random() < this.fire * 0.08 * dt) this.crew = Math.max(0, this.crew - 1);
    if (this.fire <= 0) {
      this.fire = 0;
      env.feed?.(this, this, 'Fire out');
    } else if (this.fire >= 1) {
      env.explode?.(this);
    }
  }

  /**
   * What the crew can mend at sea: the carpenter fishes the rudder and patches
   * the pumps (only so far: a proper refit needs the yard), the gunner gets
   * dismounted guns back on their carriages, and the wreck of a fallen mast is
   * cut away. Masts, hull and canvas wait for port.
   */
  repair(dt, env) {
    const w = this.crewFrac * (1 - this.fire);
    if (this.rudderHp < 60) this.rudderHp = Math.min(60, this.rudderHp + 1.2 * w * dt);
    if (this.pumpsHp < 70) this.pumpsHp = Math.min(70, this.pumpsHp + 1.5 * w * dt);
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
      const step = dt / SAIL_TIME * this.hands;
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
      } else if (!this.club) {
        this.cableOut = Math.min(SCOPE, this.cableOut + VEER * dt);
      }
    } else if (this.anchorAt) {
      this.cableOut -= HEAVE * this.hands * dt;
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
    // shot-away canvas drives less, and water in the hold makes her sluggish
    const sailing = [ease(this.set[0]), ease(this.set[1])];
    const drive = (SAIL_SPEED[1] * sailing[0] + (SAIL_SPEED[2] - SAIL_SPEED[1]) * sailing[1])
      * (0.15 + 0.85 * this.rigging) * (1 - 0.4 * this.water / 100) * (this.sinking ? 0 : 1);
    if (moored) this.speed *= Math.exp(-dt * (club ? 1.4 : 0.6));
    else {
      const target = drive * this.maxSpeed * polar(this.off);
      this.speed += (target - this.speed) * (1 - Math.exp(-dt * (target > this.speed ? 0.55 : 0.4)));
    }
    this.rudder += (this.helm - this.rudder) * (1 - Math.exp(-dt * 3.5));
    const way = clamp(this.speed / SAIL_SPEED[2], 0, 1);
    this.heading += this.rudder * (0.16 + 0.5 * way) * (0.3 + 0.7 * this.rudderHp / 100) * dt;
    if (this.wreck) {
      // a fallen mast dragging alongside slows her and pulls her round towards it
      this.speed *= Math.exp(-dt * 0.35);
      this.heading += this.wreck.side * 0.06 * way * dt;
    }
    this.speed *= 1 - 0.1 * Math.abs(this.rudder) * dt;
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
      if (moored) this.rideToAnchor(dt, wind);
      this.heading += this.spin * dt;
    }
    this.heading = wrap(this.heading);
    const fx0 = Math.cos(this.heading), fy0 = Math.sin(this.heading);
    this.x += (fx0 * this.speed - fy0 * this.slip) * dt;
    this.y += (fy0 * this.speed + fx0 * this.slip) * dt;
    if (!predict) this.damage(dt, env);
    this.reload = Math.max(0, this.reload - dt);
    if (!this.sinking) ground(this, env);
  }

  /** What the player's own browser needs to predict her: everything that moves her. */
  state() {
    return {
      id: this.id, x: this.x, y: this.y, heading: this.heading, speed: this.speed, slip: this.slip, spin: this.spin,
      rudder: this.rudder, sail: this.sail, set: this.set.slice(), anchored: this.anchored, drop: this.drop,
      cableOut: this.cableOut, anchorAt: this.anchorAt && { ...this.anchorAt }, bower: this.bower,
      club: this.club && { ...this.club }, taut: this.taut,
      lost: [this.anchors.starboard.lost, this.anchors.port.lost],
      hull: this.hull, crew: this.crew, crewMax: this.crewMax, water: this.water, leak: this.leak, sinking: this.sinking, sunk: this.sunk,
      fire: this.fire, rudderHp: this.rudderHp, pumpsHp: this.pumpsHp, reload: this.reload, ammo: this.ammo,
      gunsUp: [this.gunsUp[-1].slice(), this.gunsUp[1].slice()], rigHp: this.rigs.map((r) => r.hp),
      felled: MASTS.map((m) => this.felled[m]), wreck: this.wreck && { ...this.wreck },
      cargo: this.cargo, holdMax: this.holdMax, faction: this.faction, cls: this.cls,
    };
  }

  setState(s) {
    for (const k of ['x', 'y', 'heading', 'speed', 'slip', 'spin', 'rudder', 'sail', 'anchored', 'drop', 'cableOut', 'bower', 'taut',
      'hull', 'crew', 'crewMax', 'water', 'leak', 'sinking', 'sunk', 'fire', 'rudderHp', 'pumpsHp', 'reload', 'ammo', 'cargo', 'holdMax', 'faction']) this[k] = s[k];
    this.set = s.set.slice();
    this.anchorAt = s.anchorAt && { ...s.anchorAt };
    this.club = s.club && { ...s.club };
    this.anchors.starboard.lost = s.lost[0]; this.anchors.port.lost = s.lost[1];
    this.gunsUp[-1] = s.gunsUp[0].slice(); this.gunsUp[1] = s.gunsUp[1].slice();
    s.rigHp.forEach((hp, i) => { this.rigs[i].hp = hp; });
    MASTS.forEach((m, i) => { this.felled[m] = s.felled[i]; });
    for (const r of this.rigs) r.felled = !!this.felled[MAST_OF[r.part]];
    this.wreck = s.wreck && { ...s.wreck };
  }
}

/** Keep her off the land and the cays: she grinds along the shore rather than through it. */
export function ground(ship, env) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
  for (const off of [-24, 0, 24]) {
    let px = ship.x + fx * off, py = ship.y + fy * off;
    if (env.chart) {
      const d = env.chart.dist(px, py), min = 9;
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
        const dx = px - o.x, dy = py - o.y, d = Math.hypot(dx, dy), min = o.r + 8;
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
