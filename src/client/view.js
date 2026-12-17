/**
 * How a ship looks: the sprite stacks of her hull and rigs, heeling, pitching,
 * trimming her yards to the wind, leaving a wake. A ShipView dresses a sim Ship
 * (src/sim/ship.js): for the player's own ship that is the one her browser
 * predicts; for every other ship it is filled in from the server's snapshots.
 */
import manifest from '../../assets/manifest.js';
import { MASTS } from '../damage.js';
import { clamp, wrap, approach, smoothstep, ease, SAIL_SPEED } from '../sim/ship.js';
import { foam, flames, smokeScreen, rand } from './fx.js';
import { PLAIN } from './fitlook.js';
import { DeckCrew } from './deckcrew.js';

const STAGGER = 0.5;                     // each mast starts up to this share of the sail time after the first
// when each part of the rig starts on the sails, as a share of the stagger, comes
// with the art (rig.delay: the main goes first on a frigate); the jibs on the hull start here
const JIB_DELAY = 0.45;

/** Art px a ship sails between one mark of her wake and the next. */
export const WAKE_STEP = 2.2;
/** A bow wave's arm opens at this share of her speed, either side: the angle of a ship's wake, near enough (about 19 degrees). */
export const WAKE_OPEN = 0.34;
/**
 * What a ship leaves on the water at one step of her way (pushed onto `out`, the foam: src/client/fx.js): she is at
 * (x, y) heading (fx, fy), `info` her hull (bow, stern, beam), making `speed`, `way` of her best (0 to 1); `seen` fades
 * it with her in the mist.
 *
 *  - The bow wave: a curl of white water at her stem, and from it an arm either side, a thin line of foam that stands
 *    still along her track and runs straight out from it at WAKE_OPEN of her speed, so the two open into a V behind
 *    her however she turns. They break into dashes as they die.
 *  - The quarter waves: a fainter, narrower V from her stern.
 *  - The churned water: one band dead astern as wide as her hull, white and solid for the first third of its life,
 *    then torn into patches and lace, then only pale water, which lingers longest (`fade` 3.2: it thins fast and trails long).
 *
 * A ship barely moving leaves almost nothing.
 */
export function leaveWake(out, x, y, fx, fy, info, speed, way, seen, rnd = rand) {
  const rx = -fy, ry = fx, beam = info.beam || 8, go = Math.min(1, Math.max(0, (speed - 3) / 12));
  if (go <= 0) return;
  for (const side of [-1, 1]) {
    const open = speed * WAKE_OPEN * rnd(0.94, 1.06);
    out.push({                                                           // an arm of the bow wave
      x: x + fx * (info.bow - 3) + rx * side * 1.5, y: y + fy * (info.bow - 3) + ry * side * 1.5,
      vx: rx * side * open, vy: ry * side * open,
      r0: 1.45, r1: 2.4 + way, life: 3.4 + way * 3, age: 0, k: (0.32 + way * 0.26) * go * seen, drag: 0.12, fade: 1.6,
    });
    const curl = (4 + speed * 0.12) * rnd(0.5, 1.2);
    out.push({                                                           // the curl at her stem, washing down her side
      x: x + fx * (info.bow - 5) + rx * side * 2, y: y + fy * (info.bow - 5) + ry * side * 2,
      vx: rx * side * curl - fx * 3, vy: ry * side * curl - fy * 3,
      r0: 1.6, r1: 3.6, life: 1.1 + way * 0.9, age: 0, k: (0.30 + way * 0.30) * go * seen, drag: 1.4,
    });
    const qopen = speed * WAKE_OPEN * 0.45 * rnd(0.9, 1.1);
    out.push({                                                           // a quarter wave
      x: x + fx * (info.stern + 1) + rx * side * beam * 0.55, y: y + fy * (info.stern + 1) + ry * side * beam * 0.55,
      vx: rx * side * qopen, vy: ry * side * qopen,
      r0: 1.1, r1: 2.2, life: 2.4 + way * 2, age: 0, k: (0.14 + way * 0.16) * go * seen, drag: 0.15, fade: 1.6,
    });
  }
  // the churned water astern: some of it thick and some thin, so that it tears into patches as it dies
  const j = rnd(-0.34, 0.34) * beam, thick = rnd(0.45, 1.3);
  out.push({
    x: x + fx * (info.stern + 2) + rx * j, y: y + fy * (info.stern + 2) + ry * j,
    vx: rx * rnd(-2.5, 2.5), vy: ry * rnd(-2.5, 2.5),
    r0: 2.8, r1: beam * rnd(0.45, 0.72) + 2.5, life: 6 + way * 6, age: 0, k: (0.24 + way * 0.20) * thick * go * seen, drag: 0.5, fade: 3.2,
  });
}

export class ShipView {
  /** ship: a sim Ship; tex: the renderer's textures by manifest name; crowd: the figures' textures (men.js), for her company on deck. */
  constructor(ship, tex, crowd = null) {
    this.ship = ship;
    this.texAll = tex;
    this.tex = tex[ship.tex];
    this.look = PLAIN; this.fits = [];
    this.x = ship.x; this.y = ship.y; this.heading = ship.heading;
    this.ox = 0; this.oy = 0; this.oh = 0;   // a correction from the server, eased away
    this.roll = 0; this.pitch = 0; this.lift = 0; this.kick = 0; this.jolt = 0; this.flash = 0;
    this.phase = Math.random() * 10;
    this.wake = 0; this.stir = 0;
    this.ao = 5; this.foamRing = 0.3;
    this.deploy = [0, 0];
    this.brace = 0; this.boom = 0.6; this.boomSide = 1; this.flap = 0;
    this.anchorHide = [0, 0];
    // oars (the war canoe's paddles, the xebec's sweeps) are drawn here, pulling through their stroke: the ones built into her art are hidden
    this.oarRig = manifest[ship.tex]?.oars || null;
    this.oarsLive = !!this.oarRig;
    this.oarPhase = 0;
    this.mastCut = [0, 0, 0];
    this.holes = 0; this.sunk = 0;
    this.rigs = ship.rigs.map((r, i) => {
      const m = manifest[r.name];
      return {
        tex: tex[r.name], kind: r.kind, along: r.along, anchor: this, ao: 0,
        delay: (m.delay ?? 0.5) + Math.random() * 0.08,
        braceRate: (m.braceRate || 0.7) * (0.92 + Math.random() * 0.16),
        brace: 0, x: ship.x, y: ship.y, heading: ship.heading, tiltHeading: ship.heading, deploy: [0, 0], flap: 0,
        phase: this.phase * 3 + i * 1.7, part: r.part, sim: r, group: r.group, belly: 0,
        lateen: (m.gaff?.[5] || 0) > 0,                         // a lateen: its big loose cloth fills and eases with each gust
      };
    });
    // her company on deck (deckcrew.js), where her art says they stand
    this.crew = crowd && manifest[ship.tex]?.crew ? new DeckCrew(this, crowd) : null;
  }

  get stacks() { return [this, ...this.rigs, ...this.fits.filter((f) => f.tex), ...(this.crew ? this.crew.stacks : [])]; }

  /**
   * Dress her as she is fitted (src/client/fitlook.js fitLook): the look her guns, canvas, bottom and planking are
   * drawn with, and the fittings that show on her, each a stack in her own frame drawn once its texture is loaded.
   */
  dress(look = PLAIN) {
    this.look = look;
    this.fits = look.fits.map((name) => {
      // one that goes with a rig is drawn as that rig is, turning with its yards: it takes everything else from it
      const rigOf = manifest[name]?.rigOf;
      const fitting = manifest[name]?.fitting;           // which fitting it draws, for the parts in it (fitlook.js)
      if (!rigOf) return { name, fitting, tex: this.texAll[name], anchor: this, ao: 0, look };
      const rig = this.rigs.find((r) => r.sim.name === rigOf);
      return rig && Object.assign(Object.create(rig), { name, fitting, tex: this.texAll[name], onRig: true });
    }).filter(Boolean);
    for (const r of this.rigs) r.look = look;
  }

  /** Nudge the drawn position by a correction, to be eased away rather than jumped. */
  correct(dx, dy, dh) {
    if (Math.hypot(dx, dy) > 80) { this.ox = this.oy = this.oh = 0; return; }   // a respawn or a big miss: jump
    this.ox += dx; this.oy += dy; this.oh = wrap(this.oh + dh);
  }

  /** How far a part of the rig that starts `delay` (share of the stagger) late has got. */
  staggered(delay, out) {
    const set = this.ship.set;
    for (let i = 0; i < 2; i++) out[i] = ease(clamp(set[i] * (1 + STAGGER) - delay * STAGGER, 0, 1));
    return out;
  }

  /** Swing the yards and spanker to the wind, and place each rig on the hull. */
  trim(dt, t, wind) {
    const s = this.ship;
    const rel = wrap(wind.angle - this.heading);          // where the wind blows to, from the bow
    const off = Math.PI - Math.abs(rel);
    // the yards square across before the wind and come round towards the bow as
    // it draws ahead; through the eye of the wind they swing over to the other tack
    let want = clamp(rel / 2, -0.72, 0.72);
    if (Math.abs(rel) > Math.PI - 0.12 && Math.sign(rel) !== Math.sign(this.brace)) want = Math.sign(this.brace) * 0.72;
    this.brace = want;                                    // each mast follows at its own pace
    // the spanker's boom lies out to leeward and gybes across when the wind gets round behind
    if (Math.abs(rel) > 0.12 && Math.sign(rel) !== -this.boomSide) this.boomSide = -Math.sign(rel);
    const out = clamp(0.15 + (Math.PI - 0.8 - Math.abs(rel)) * 0.55, 0.12, 1.25);
    this.boom = approach(this.boom, this.boomSide * out, 1.7 * dt);

    const gust = 0.5 + 0.5 * Math.sin(t * 0.7 + this.phase) * Math.sin(t * 0.23 + this.phase * 2);
    this.flap = smoothstep(s.stats.luff[0], s.stats.luff[1], off);
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading);
    this.staggered(JIB_DELAY, this.deploy);
    if (s.felled[s.jibMast]) this.deploy[0] = this.deploy[1] = 0;   // the jibs' stays went with the foremast
    {
      // her jibs fill out to leeward too, on the hull (JIB_GLSL), easing and filling with the gusts
      const lee = wind.x * Math.sin(this.heading) - wind.y * Math.cos(this.heading) > 0 ? 1 : -1;
      this.jibBelly = approach(this.jibBelly || 0, -lee * (1 - this.flap) * this.deploy[0] * (0.7 + 0.6 * gust), 2.2 * dt);
    }
    for (const r of this.rigs) {
      r.x = this.x + fx * r.along; r.y = this.y + fy * r.along;
      this.staggered(r.delay, r.deploy);
      r.brace = approach(r.brace, this.brace, r.braceRate * dt);
      // the yards give a little to every gust, each in its own time
      const give = 0.03 * Math.sin(t * 1.1 + r.phase) * (0.4 + gust);
      r.heading = this.heading + (r.kind === 'square' ? r.brace + give : r.kind === 'foreaft' ? this.boom + give * 0.6 : 0);
      if (r.kind === 'flag') r.heading = wind.angle + Math.PI;   // the pennant streams downwind
      if (r.kind === 'foreaft') {
        // the wind fills the sail out to leeward (the side of the slice's +x it blows towards),
        // less as she comes up into it; it fills over on the other side as she gybes or tacks
        const lee = wind.x * Math.sin(r.heading) - wind.y * Math.cos(r.heading) > 0 ? 1 : -1;
        r.belly = approach(r.belly, -lee * (1 - this.flap) * r.deploy[r.group] * (r.lateen ? 0.7 + 0.6 * gust : 1), 2.2 * dt);
      }
      r.tiltHeading = this.heading;
      r.roll = this.roll; r.pitch = this.pitch; r.lift = this.lift; r.flash = this.flash;
      r.flap = r.kind === 'flag' ? gust : Math.min(1, this.flap + 0.08 * gust);
      r.sunk = r.sim.felled || (r.kind === 'flag' && s.struck) ? 999 : this.sunk;   // a struck merchantman has hauled down her colours
      r.holes = (1 - r.sim.hp / 100) * 0.55;
    }
    for (const f of this.fits) {                          // her fittings sit on her and move with her
      f.tex ||= this.texAll[f.name];
      if (f.onRig) continue;                              // (or with their rig, which they follow of themselves)
      f.x = this.x; f.y = this.y; f.heading = f.tiltHeading = this.heading;
      f.roll = this.roll; f.pitch = this.pitch; f.lift = this.lift; f.flash = this.flash; f.sunk = this.sunk;
    }
  }

  animate(dt, t, wind) {
    const s = this.ship;
    const k = Math.exp(-dt * 6);
    this.ox *= k; this.oy *= k; this.oh *= k;
    this.x = s.x + this.ox; this.y = s.y + this.oy; this.heading = s.heading + this.oh;
    this.sunk = s.sunk;
    this.foamRing = s.sinking ? 0 : 0.3;

    // the hull heels out of a turn and rides the swell
    const way = clamp(s.speed / SAIL_SPEED[2], 0, 1);
    const swell = 0.5 + way * 0.6;
    const heel = -s.rudder * way * 0.2 - s.spin * 0.25 + (s.wreck ? s.wreck.side * 0.05 : 0) + s.water / 100 * 0.09
      + (s.sinking ? s.sunk * 0.02 : 0) + Math.sin(t * 1.15 + this.phase) * 0.035 * swell + this.kick;
    this.roll += (heel - this.roll) * (1 - Math.exp(-dt * 4));
    this.pitch = Math.sin(t * 1.6 + this.phase * 2) * 0.03 * swell + this.jolt;   // a blow at the bow or stern pitches her
    this.lift = Math.sin(t * 1.6 + this.phase * 2 + 1.2) * 0.7;
    this.kick *= Math.exp(-dt * 5);
    this.jolt *= Math.exp(-dt * 4);
    this.flash *= Math.exp(-dt * 14);
    this.trim(dt, t, wind);
    if (this.oarRig) this.row(dt);
    this.crew?.update(dt, t);
    this.anchorHide = ['starboard', 'port'].map((n) => (s.anchors[n].lost || (s.bower === n && s.drop > 0) ? 1 : 0));
    // a shot-away mast leaves a stump a few feet above the deck
    MASTS.forEach((m, i) => { this.mastCut[i] = s.felled[m] ? s.mastBase[m] + 10 : 0; });
    this.holes = (1 - s.rigging) * 0.45;                  // the jibs suffer too
    // her hull shows what she has taken: shot holes and torn planking as it goes, and black where she has burned
    this.scars = hullScars(s.hull); this.char = s.charred || 0;

    if (s.fire > 0 && !s.sinking) flames(s, this, dt, wind);
    if ((s.smoke || s.smokeLeft > 0) && !s.sinking) smokeScreen(s, this, dt, wind);   // smoke pots (a consumable)
    if (s.sinking && Math.random() < dt * 6 && s.sunk < 30) {
      foam.push({ x: this.x + rand(-0.8, 0.8) * s.half, y: this.y + rand(-8, 8), vx: rand(-4, 4), vy: rand(-4, 4), r0: 2, r1: 6, life: 2, age: 0, k: 0.6, drag: 1 });
    }
    // the water stirs where the cable goes in
    if (s.anchorAt && (this.stir += dt) > 0.4) {
      this.stir = 0;
      const e = this.cableEntry();
      foam.push({ x: e[0], y: e[1], vx: rand(-1, 1), vy: rand(-1, 1), r0: 0.8, r1: 3 + s.taut * 1.5, life: 1.6, age: 0, k: 0.3 + 0.2 * s.taut, drag: 1 });
    }

    // wake: foam is left behind on the water, it does not follow the ship; faint while she is, coming out of the mist
    this.wake += (s.sinking ? 0 : s.speed) * dt;
    if (this.wake > WAKE_STEP) {
      const fx = Math.cos(this.heading), fy = Math.sin(this.heading);
      while (this.wake > WAKE_STEP) { this.wake -= WAKE_STEP; leaveWake(foam, this.x, this.y, fx, fy, s.info, s.speed, way, this.fade ?? 1, rand); }
    }
  }

  /**
   * Her rowers' stroke: the blades go in forward (the catch), pull aft through the water and come forward again
   * clear of it, quicker the faster she goes, a paddle quicker than a long sweep. When she has no way on they
   * finish the stroke and lie on their oars, blades forward in the water. Each catch splashes.
   */
  row(dt) {
    const s = this.ship, o = this.oarRig, TAU = Math.PI * 2;
    const moving = !s.sinking && !s.held && (Math.abs(s.speed) > 2 || Math.abs(s.spin) > 0.15);
    const pace = o.reach < 6 ? 0.55 + 0.6 * clamp(Math.abs(s.speed) / 25, 0, 1) : 0.32 + 0.3 * clamp(Math.abs(s.speed) / 30, 0, 1);
    const before = this.oarPhase;
    if (moving) this.oarPhase += TAU * pace * dt;
    else if (this.oarPhase % TAU > 0.01) this.oarPhase = Math.min(Math.ceil(this.oarPhase / TAU) * TAU, this.oarPhase + TAU * 0.5 * dt);
    if (this.oarPhase > 1e4) this.oarPhase -= Math.floor(this.oarPhase / TAU) * TAU;
    if (moving && Math.floor(this.oarPhase / TAU) > Math.floor(before / TAU)) {
      for (const [x, y] of this.oarTips()) foam.push({ x, y, vx: rand(-1, 1), vy: rand(-1, 1), r0: 0.6, r1: 1.8 + o.reach * 0.12, life: 0.9, age: 0, k: 0.32 * (this.fade ?? 1), drag: 1 });   // faint with her in the mist
    }
  }

  /** Her ship-frame point (along, across +port, up) in the world as drawn, leaning with her heel and pitch. */
  shipPoint(al, ac, z) {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), h = z + this.lift;
    return [this.x + fx * al + fy * ac + h * (-fy * this.roll + fx * this.pitch), this.y + fy * al - fx * ac + h * (fx * this.roll + fy * this.pitch), h];
  }

  /** Where each oar's blade is in its stroke, in her frame: [along, across, up]. */
  blade(lock) {
    const o = this.oarRig, p = ((this.oarPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const side = Math.sign(lock[1]) || 1;
    return [lock[0] - o.rake + o.reach * 0.42 * Math.cos(p), lock[1] + side * o.reach, p < Math.PI ? 0.15 : 0.15 + o.reach * 0.3 * Math.sin(p - Math.PI)];
  }

  /** The blades in the world, for the splash at the catch. */
  oarTips() {
    if (!this.oarRig) return [];
    return this.oarRig.locks.filter((l, i) => !this.oarsManned || this.oarsManned.has(i)).map((l) => this.shipPoint(...this.blade(l)));
  }

  /**
   * The oars as dots, [x, y, height, rgb, size], from the loom inboard of the rail out to the blade: each a lever on the
   * rail, so the loom swings the other way to the blade. The game hides the oars in her art (kind 11) and draws these.
   */
  oarPoints(out) {
    const o = this.oarRig, s = this.ship;
    if (!o || s.gone || s.sunk > 2) return;
    for (const [i, lock] of o.locks.entries()) {
      if (this.oarsManned && !this.oarsManned.has(i)) continue;            // nobody at her (deckcrew.js): her paddle lies inboard
      const [ba, bc, bz] = this.blade(lock);
      const [la, lc, lz] = lock;
      const a0 = la + (la - ba) * 0.3, c0 = lc + (lc - bc) * 0.3, z0 = lz + (lz - bz) * 0.3;   // the loom, in the rowers' hands
      const len = Math.hypot(ba - a0, bc - c0, bz - z0), n = Math.ceil(len / 0.3);
      for (let i = 0; i <= n; i++) {
        const t = i / n, blade = (1 - t) * len < 1.4;
        const a = a0 + (ba - a0) * t, c = c0 + (bc - c0) * t, z = z0 + (bz - z0) * t;
        out.push([...this.shipPoint(a, c, z), blade ? o.blade : o.shaft, blade ? 1.3 : 0.9]);
        if (blade) out.push([...this.shipPoint(a - 0.4, c, z), o.blade, 1.3], [...this.shipPoint(a + 0.4, c, z), o.blade, 1.3]);
      }
    }
  }

  /** Where the cable leaves the ship, as drawn (x, y, height). */
  catheadPoint() {
    const s = this.ship, name = s.bower || 'starboard';
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), [al, ac, up] = s.anchors[name].cat;
    return [this.x + fx * al + fy * ac, this.y + fy * al - fx * ac, up + this.lift];
  }

  /** Where the cable goes into the water: under the cathead when slack, further out towards the anchor when taut. */
  cableEntry() {
    const s = this.ship, [hx, hy, hz] = this.catheadPoint();
    if (!s.anchorAt) return [hx, hy];
    const dx = s.anchorAt.x - hx, dy = s.anchorAt.y - hy, d = Math.hypot(dx, dy) || 1;
    const reach = Math.min(d, hz * (0.25 + 1.3 * (s.taut || 0)));
    return [hx + dx / d * reach, hy + dy / d * reach];
  }

  /** Points along the visible cable (and the anchor itself while it falls or comes up), as [x, y, height, kind]. */
  cablePoints(out) {
    const s = this.ship;
    if (s.drop <= 0 || !s.bower) return;
    const [hx, hy, hz] = this.catheadPoint();
    if (!s.anchorAt) {
      // falling to the water, or being catted back up: straight down from the cathead
      const k = s.drop, z = hz * (1 - k * k);
      for (let h = hz; h > z; h -= 0.35) out.push([hx, hy, h, 0]);
      for (const [a, b, c] of [[0, 0, 0], [0.6, 0, 0], [-0.6, 0, 0], [0, 0, -0.6], [0.9, 0, -0.9], [-0.9, 0, -0.9], [0, 0, 0.7]]) {
        out.push([hx + a * Math.sin(this.heading), hy - a * Math.cos(this.heading), z + c + b, 1]);
      }
      return;
    }
    const [ex, ey] = this.cableEntry();
    const p = 1 + 0.9 * (1 - (s.taut || 0));              // slack cable hangs, taut cable runs straight
    const n = Math.ceil(Math.hypot(ex - hx, ey - hy, hz) / 0.3);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      out.push([hx + (ex - hx) * t, hy + (ey - hy) * t, hz * Math.pow(1 - t, p), 0]);
    }
  }
}

const lerp = (a, b, f) => a + (b - a) * f;
const lerpAngle = (a, b, f) => a + wrap(b - a) * f;

/** How shot up a hull of `hull` points (100 sound, 0 sinking) looks: 0 none to 1. The first few balls leave no mark to speak of. */
export const hullScars = (hull) => Math.max(0, Math.min(1, (96 - hull) / 96));

/** Fill in a remote ship from the two snapshots either side of the moment being drawn. */
export function applyRemote(ship, a, b, f) {
  ship.x = lerp(a.x, b.x, f); ship.y = lerp(a.y, b.y, f);
  ship.heading = lerpAngle(a.heading, b.heading, f);
  for (const k of ['speed', 'slip', 'spin', 'rudder', 'sunk', 'drop', 'cableOut', 'taut']) ship[k] = lerp(a[k], b[k], f);
  ship.set[0] = lerp(a.set[0], b.set[0], f); ship.set[1] = lerp(a.set[1], b.set[1], f);
  for (const k of ['sail', 'hull', 'water', 'crew', 'crewMax', 'fire', 'charred', 'anchored', 'bower', 'sinking', 'faction', 'cargo', 'reloadPort', 'reloadStbd', 'exploded', 'outlaw', 'prize', 'player', 'struck', 'smoke', 'grog', 'tallow', 'douse', 'boost']) ship[k] = b[k];
  ship.anchorAt = b.anchorAt;
  ship.club = b.club ? {} : null;
  ship.wreck = b.wreck;
  ship.anchors.starboard.lost = b.lost[0]; ship.anchors.port.lost = b.lost[1];
  MASTS.forEach((m, i) => { if (m in ship.felled) ship.felled[m] = b.felled[i]; });
  ship.rigs.forEach((r, i) => { r.hp = b.rigHp[i] ?? 100; r.felled = !!ship.felled[r.mast]; });
}
