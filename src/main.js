import manifest from '../assets/manifest.js';
import { Renderer, DiscBatch, SQUASH } from './renderer.js';
import { AMMO, AMMO_ORDER, MASTS, MAST_OF, resolveHull, resolveRig, fell, poisson } from './damage.js';

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = (x, y) => { const l = Math.hypot(x, y); return { x: x / l, y: y / l }; };

// World units are art pixels. x is right and y is down when the camera angle is 0.
const SUN = norm(-0.92, -0.25);          // horizontal direction towards the sun
const SWELL = norm(0.42, 0.91);         // the way the waves travel; the wind started out this way
const WIND_BASE = Math.atan2(SWELL.y, SWELL.x);
let windAngle = WIND_BASE;              // the way the wind blows, which wanders slowly round
const WIND = { x: SWELL.x, y: SWELL.y };
const SHADOW_LEN = 0.62;
const SAIL_SPEED = [0, 24, 50];         // art px per second at each sail setting
const GRAVITY = 70;
const SCALES = [2, 3, 4, 6, 8, 10, 12];  // screen pixels per art pixel

const canvas = document.getElementById('game');
const hud = {
  sails: document.getElementById('sails'),
  pips: [...document.querySelectorAll('#pips i')],
  speed: document.getElementById('speed'),
  msg: document.getElementById('msg'),
  water: document.getElementById('water'),
  anchor: document.getElementById('anchor'),
  hull: document.getElementById('hullBar'),
  rig: document.getElementById('rigBar'),
  hold: document.getElementById('waterBar'),
  rudderBar: document.getElementById('rudderBar'),
  pumpBar: document.getElementById('pumpBar'),
  fireBar: document.getElementById('fireBar'),
  guns: document.getElementById('guns'),
  feed: document.getElementById('feed'),
  crew: document.getElementById('crew'),
  ammo: document.getElementById('ammo'),
  anchors: document.getElementById('anchors'),
  toast: document.getElementById('toast'),
  foe: document.getElementById('foe'),
  foeHull: document.getElementById('foeHull'),
  foeRig: document.getElementById('foeRig'),
  foeCrew: document.getElementById('foeCrew'),
  windArrow: document.getElementById('windArrow'),
  pos: document.getElementById('pos'),
};

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
const held = new Set();
let touched = false;                    // any input yet? until then the camera drifts on its own
let zoomSteps = 0;
let realWater = true;                   // realistic 3D waves, or the pixel-art ocean
let waterDetail = 14;                   // wave octaves for the 3D water; drops if the frame rate suffers
const actions = {
  sailUp: () => { player.sail = Math.min(2, player.sail + 1); },
  sailDown: () => { player.sail = Math.max(0, player.sail - 1); },
  fire: () => fireBroadsides(player),
  anchor: () => player.toggleAnchor(),
  anchorTurn: () => player.anchorTurn(player.helm || 1),
  ammo: () => { player.ammo = AMMO_ORDER[(AMMO_ORDER.indexOf(player.ammo) + 1) % AMMO_ORDER.length]; },
  ammo1: () => { player.ammo = 'round'; },
  ammo2: () => { player.ammo = 'chain'; },
  ammo3: () => { player.ammo = 'grape'; },
  water: () => { realWater = !realWater; hudState = ''; },
};
const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyQ: 'camLeft', KeyE: 'camRight',
};
const KEYACT = { KeyW: 'sailUp', ArrowUp: 'sailUp', KeyS: 'sailDown', ArrowDown: 'sailDown', Space: 'fire', KeyV: 'water', KeyF: 'anchor',
  KeyR: 'anchorTurn', KeyC: 'ammo', Digit1: 'ammo1', Digit2: 'ammo2', Digit3: 'ammo3' };

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (KEYMAP[e.code]) { held.add(KEYMAP[e.code]); touched = true; e.preventDefault(); }
  if (KEYACT[e.code]) { if (!e.repeat) actions[KEYACT[e.code]](); touched = true; e.preventDefault(); }
});
window.addEventListener('keyup', (e) => { if (KEYMAP[e.code]) held.delete(KEYMAP[e.code]); });
window.addEventListener('blur', () => held.clear());
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomSteps = clamp(zoomSteps + (e.deltaY < 0 ? 1 : -1), -2, 4);
}, { passive: false });

// drag anywhere on the sea to swing the camera
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { id: e.pointerId, x: e.clientX }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x;
  if (Math.abs(dx) > 0) { cam.angle -= dx * 0.006; drag.x = e.clientX; touched = true; }
});
const endDrag = (e) => { if (drag && drag.id === e.pointerId) drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

for (const b of document.querySelectorAll('[data-hold]')) {
  const name = b.dataset.hold;
  const on = (e) => { e.preventDefault(); held.add(name); touched = true; };
  const off = () => held.delete(name);
  b.addEventListener('pointerdown', on);
  b.addEventListener('pointerup', off);
  b.addEventListener('pointerleave', off);
  b.addEventListener('pointercancel', off);
}
for (const b of document.querySelectorAll('[data-tap]')) {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); actions[b.dataset.tap](); touched = true; });
}

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
const cam = { x: 0, y: 0, angle: 0, spin: 0, cos: 1, sin: 0 };
const stacks = [];          // everything drawn as a sprite stack
const obstacles = [];       // islands and rocks: { x, y, r }
const ships = [];
const foam = [];            // blobs on the water surface
const air = [];             // smoke, spray, splinters
const balls = [];
const pending = [];         // cannon shots waiting on their fuse
let player, merchant;
let shake = 0;

const ANCHOR_FALL = 0.35;                // seconds for the anchor to drop from its cathead to the water
const ANCHOR_CAT = 1.2;                  // seconds to cat it back up once it breaks out
const SCOPE = 34;                        // art px of cable veered out once the anchor is down
const VEER = 9;                          // art px a second the crew pays it out at, even with no strain on it
const HEAVE = 8;                         // art px a second the capstan brings it in at
const BRAKE = 4;                         // the drag of the cable running out round the bitts
const CABLE_K = 6, CABLE_DAMP = 4;       // once it is all out it pulls like a stiff, damped spring
const SHIP_INERTIA = 280;                // resistance to being swung round, against a mass of 1
const CLUB_SCOPE = 3;                    // art px of cable for an anchor turn: snubbed at once
const CREW_MAX = 60;
// how much each mast's canvas counts towards her speed
const RIG_DRIVE = { fore: 0.3, main: 0.4, mizzen: 0.15, spanker: 0.15, pennant: 0 };
const SAIL_TIME = 2.2;                   // seconds to set or take in a group of sails, every mast included
const STAGGER = 0.5;                     // each mast starts up to this share of SAIL_TIME after the first
// when each part of the rig starts on the sails, as a share of the stagger: the
// main goes first, then the fore, the jibs (on the hull) and the mizzen
const RIG_DELAY = { main: 0, fore: 0.25, hull: 0.45, mizzen: 0.6, spanker: 0.85, pennant: 0 };
// how fast each mast's yards swing round, so they never move in lockstep
const RIG_BRACE_RATE = { fore: 0.8, main: 0.7, mizzen: 0.62 };
const ease = (t) => t * t * (3 - 2 * t);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const approach = (v, to, step) => v + clamp(to - v, -step, step);

/**
 * How much of the wind's push the ship gets, by how far off the wind it points
 * (0 = straight into it, PI = straight before it). Best on a reach, a little
 * slower dead downwind. Head to wind she still makes slow headway (a quarter of
 * her speed), so she can always get home; but close hauled, about 55 to 60
 * degrees off, she makes good a quarter more towards the wind than that, so
 * tacking upwind in a zig-zag gets there sooner.
 */
const BEST_UPWIND = 0.98;                // the angle off the wind that makes best way towards it
function polar(off) {
  if (off < 0.6) return 0.24;
  if (off < 0.85) return 0.24 + (0.45 - 0.24) * smoothstep(0.6, 0.85, off);
  if (off < 1.25) return 0.45 + (0.75 - 0.45) * (off - 0.85) / 0.4;
  if (off < 1.85) return 0.75 + 0.25 * (off - 1.25) / 0.6;
  if (off < 2.4) return 1;
  return 1 - 0.15 * (off - 2.4) / (Math.PI - 2.4);
}

function pointOfSail(off) {
  if (off < 0.8) return 'Head to wind';
  if (off < 1.12) return 'Close hauled \u2605';  // best way to windward
  if (off < 1.3) return 'Close hauled';
  if (off < 1.95) return 'Beam reach';
  if (off < 2.7) return 'Broad reach';
  return 'Running';
}

class Ship {
  constructor(tex, rigs, x, y, heading) {
    this.tex = tex;
    this.set = [0, 0];                    // how far sail groups A and B are set, 0..1 before easing
    this.deploy = [0, 0];                 // the jibs on the hull, which follow the masts a little behind
    this.sailing = [0, 0];                // how much canvas is drawing overall
    this.x = x; this.y = y; this.heading = heading;
    this.speed = 0; this.sail = 0; this.rudder = 0; this.helm = 0;
    this.roll = 0; this.pitch = 0; this.lift = 0; this.kick = 0;
    this.phase = Math.random() * 10;
    this.wake = 0; this.reload = 0; this.flash = 0;
    this.ao = 5; this.foamRing = 0.3;
    this.maxSpeed = 1;
    this.off = Math.PI / 2;               // how far off the wind it points
    this.flap = 0;                        // 1 when the sails are shaking, head to wind
    this.brace = 0;                       // how far the yards are swung round
    this.boom = 0.6;                      // how far the spanker's boom is out
    this.boomSide = 1;
    this.anchored = false;                // the order: let go, or weigh
    this.drop = 0;                        // 0 on its cathead .. 1 in the water
    this.cableOut = 0;                    // art px of cable out once the anchor is on the bottom
    this.anchorAt = null;                 // where it lies on the bottom
    this.bower = null;                    // which anchor is in use: 'starboard' or 'port'
    this.club = null;                     // an anchor turn in progress
    const cats = tex.meta.catheads || { starboard: [23, -7.75, 8.5], port: [23, 7.75, 8.5] };
    this.anchors = { starboard: { cat: cats.starboard, lost: false }, port: { cat: cats.port, lost: false } };
    this.anchorHide = [0, 0];             // which anchors the hull should not draw on their catheads
    this.slip = 0;                        // sideways drift, art px per second
    this.spin = 0;                        // turning not from the rudder, radians per second
    // damage
    this.hull = 100;                      // the hull's strength
    this.crew = CREW_MAX;
    this.water = 0;                       // in the hold: at 100 she founders
    this.leak = 0;                        // water a second coming in through shot holes
    this.sinking = false;
    this.sunk = 0;                        // art px she has settled or gone down by
    this.gone = false;                    // under the waves
    this.ammo = 'round';
    this.reloadTime = 3;                  // seconds for a full crew to reload a broadside
    this.guns = [-8.7, -3.7, 1.3, 6.3, 11.3];   // gun ports along each side, art px from the centre
    this.aggro = false;                   // fired on, so she fights back
    // what a hit can find (see damage.js)
    this.mastBase = tex.meta.mastBase || { fore: 17, main: 13, mizzen: 19 };
    this.mastCut = [0, 0, 0];             // where each mast is shot through, for the shader: 0 standing
    this.resetParts();
    // the yards and sails of each mast, the spanker and the pennant, each
    // drawn as its own stack so it can turn about its mast
    const part = (t) => t.meta.file.replace(/^.*_|\.png$/g, '');
    this.rigs = rigs.map((t, i) => ({
      tex: t, kind: t.meta.kind, along: t.meta.along, anchor: this, ao: 0,
      delay: (RIG_DELAY[part(t)] ?? 0.5) + Math.random() * 0.08,
      braceRate: (RIG_BRACE_RATE[part(t)] || 0.7) * (0.92 + Math.random() * 0.16),
      brace: 0, x, y, heading, tiltHeading: heading, deploy: [0, 0], flap: 0, phase: this.phase * 3 + i * 1.7,
      part: part(t), hp: 100, holes: 0, felled: false,
    }));
  }

  /** Everything that can be shot to pieces, sound again. */
  resetParts() {
    this.rudderHp = 100;                  // a damaged rudder answers the helm slowly
    this.pumpsHp = 100;                   // smashed pumps clear the hold slowly
    this.fire = 0;                        // 0 none .. 1 the fire reaches the magazine
    this.gunsUp = { [-1]: this.guns.map(() => true), [1]: this.guns.map(() => true) };
    this.remount = 0;                     // the gunner's progress getting a dismounted gun back on its carriage
    this.masts = { fore: 100, main: 100, mizzen: 100 };
    this.felled = { fore: false, main: false, mizzen: false };
    this.wreck = null;                    // a fallen mast dragging alongside
    this.mastCut = [0, 0, 0];
    this.exploded = false;
    for (const r of this.rigs || []) { r.hp = 100; r.felled = false; }
  }

  get crewFrac() { return this.crew / CREW_MAX; }
  /** How well her people work the ship: sails, guns, pumps and capstan all go slower with fewer hands, and with a fire to fight. */
  get hands() { return (0.35 + 0.65 * this.crewFrac) * (1 - 0.3 * this.fire); }
  gunsReady(side) { return this.gunsUp[side].filter(Boolean).length; }
  /** How much of her driving canvas is still whole. */
  get rigging() { return this.rigs.reduce((a, r) => a + (RIG_DRIVE[r.part] || 0) * r.hp / 100, 0); }

  /** Where an anchor's cable leaves the ship, in the world (x, y, height). */
  catheadPoint(name = this.bower || 'starboard') {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), [al, ac, up] = this.anchors[name].cat;
    // slice +x is (sin, -cos) of the heading
    return [this.x + fx * al + fy * ac, this.y + fy * al - fx * ac, up + this.lift];
  }

  /** The anchor to use: the starboard bower if she still has it. */
  freeAnchor(prefer = 'starboard') {
    const other = prefer === 'starboard' ? 'port' : 'starboard';
    return !this.anchors[prefer].lost ? prefer : (!this.anchors[other].lost ? other : null);
  }

  toggleAnchor() {
    if (this.club || this.sinking) return;
    if (this.anchored) { this.anchored = false; return; }          // weigh
    if (!this.bower) {
      this.bower = this.freeAnchor();
      if (!this.bower) { if (this === player) toast('No anchors left'); return; }
    }
    this.anchored = true;
  }

  /**
   * Anchor turn: let go an anchor under way on a short cable. It bites at once,
   * holds the bow, and her way swings the stern round it, the harder the faster
   * she was going. Then the cable is cut and that anchor is left on the bottom.
   * The side of the anchor is the way she turns.
   */
  anchorTurn(dir) {
    if (this.anchored || this.bower || this.club || this.sinking) return;
    if (this.speed < 6) { if (this === player) toast('Need way on for an anchor turn'); return; }
    const name = this.freeAnchor(dir < 0 ? 'port' : 'starboard');
    if (!name) { if (this === player) toast('No anchors left'); return; }
    const power = clamp(this.speed / 40, 0.25, 1);
    this.bower = name;
    this.anchored = true;
    this.club = { side: name === 'starboard' ? 1 : -1, target: 1.0 + 1.4 * power, power, turned: 0, t: 0 };
  }

  cableLength() { return this.cableOut; }

  /**
   * The cable pulls on the bow like a damped spring whenever it is taut, so a
   * ship that lets go under way runs on until the cable fetches up, is snubbed
   * round by it, and swings and surges a while before settling to lie head to
   * wind. The wind pushes her back on the cable meanwhile.
   */
  rideToAnchor(dt) {
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), rx = -fy, ry = fx;
    let ax = WIND.x * 1.2, ay = WIND.y * 1.2;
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
    this.spin -= Math.sin(wrap(windAngle - this.heading)) * 0.08 * dt;
    // the water stirs where the cable goes in
    this.stir = (this.stir || 0) + dt;
    if (this.stir > 0.4) {
      this.stir = 0;
      const e = this.cableEntry();
      foam.push({ x: e[0], y: e[1], vx: rand(-1, 1), vy: rand(-1, 1), r0: 0.8, r1: 3 + this.taut * 1.5, life: 1.6, age: 0, k: 0.3 + 0.2 * this.taut, drag: 1 });
    }
  }

  /** Where the cable goes into the water: under the cathead when slack, further out towards the anchor when taut. */
  cableEntry() {
    const [hx, hy, hz] = this.catheadPoint();
    if (!this.anchorAt) return [hx, hy];
    const dx = this.anchorAt.x - hx, dy = this.anchorAt.y - hy, d = Math.hypot(dx, dy) || 1;
    const reach = Math.min(d, hz * (0.25 + 1.3 * (this.taut || 0)));
    return [hx + dx / d * reach, hy + dy / d * reach];
  }

  /** Points along the visible cable (and the anchor itself while it falls or comes up), as [x, y, height, kind]. */
  cablePoints(out) {
    if (this.drop <= 0) return;
    const [hx, hy, hz] = this.catheadPoint();
    if (!this.anchorAt) {
      // falling to the water, or being catted back up: straight down from the cathead
      const k = this.drop, z = hz * (1 - k * k);
      for (let h = hz; h > z; h -= 0.35) out.push([hx, hy, h, 0]);
      for (const [a, b, c] of [[0, 0, 0], [0.6, 0, 0], [-0.6, 0, 0], [0, 0, -0.6], [0.9, 0, -0.9], [-0.9, 0, -0.9], [0, 0, 0.7]]) {
        out.push([hx + a * Math.sin(this.heading), hy - a * Math.cos(this.heading), z + c + b, 1]);
      }
      return;
    }
    const [ex, ey] = this.cableEntry();
    const p = 1 + 0.9 * (1 - (this.taut || 0));              // slack cable hangs, taut cable runs straight
    const n = Math.ceil(Math.hypot(ex - hx, ey - hy, hz) / 0.3);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      out.push([hx + (ex - hx) * t, hy + (ey - hy) * t, hz * Math.pow(1 - t, p), 0]);
    }
  }

  /** The end of an anchor turn: cut the cable and leave the anchor on the bottom. */
  cutCable() {
    const [hx, hy] = this.catheadPoint();
    splash(hx, hy);
    this.anchors[this.bower].lost = true;
    this.spin *= 0.25;                                   // let go of the bow, the swing dies away
    if (this === player) toast(`${this.bower === 'starboard' ? 'Starboard' : 'Port'} anchor cut away`);
    this.anchorAt = null; this.anchored = false; this.bower = null; this.club = null;
    this.drop = 0; this.cableOut = 0;
  }

  /** Leaks, pumps and the carpenter; a hold full of water and she goes down. */
  damage(dt) {
    if (this.gone) return;
    if (!this.sinking) {
      const weak = this.hull < 25 ? (25 - this.hull) * 0.03 : 0;   // a shattered hull lets the sea in everywhere
      this.water += (this.leak + weak) * dt;
      this.water = Math.max(0, this.water - 1.6 * this.crewFrac * (0.25 + 0.75 * this.pumpsHp / 100) * dt);   // the pumps
      this.leak = Math.max(0, this.leak - 0.012 * this.crewFrac * dt); // the carpenter plugging shot holes
      if (this.crew <= 0) this.water += 0.5 * dt;                       // no one left to work her
      if (this.water >= 100) {
        this.sinking = true; this.water = 100; this.foamRing = 0;
        if (this === player) toast('She\u2019s going down!');
        for (let i = 0; i < 3; i++) splash(this.x + rand(-20, 20), this.y + rand(-8, 8));
      }
      this.sunk = this.water / 100 * 1.5;                              // she settles as she fills
      this.burn(dt);
      this.repair(dt);
    } else {
      this.sunk += (1.5 + this.sunk * 0.4) * dt;
      this.speed *= Math.exp(-dt * 1.5);
      if (Math.random() < dt * 6) foam.push({ x: this.x + rand(-25, 25), y: this.y + rand(-8, 8), vx: rand(-4, 4), vy: rand(-4, 4), r0: 2, r1: 6, life: 2, age: 0, k: 0.6, drag: 1 });
      if (this.sunk > 40) this.gone = true;
    }
    for (const r of this.rigs) { r.sunk = r.felled ? 999 : this.sunk; r.holes = (1 - r.hp / 100) * 0.55; }
    // a shot-away mast leaves a stump a few feet above the deck
    MASTS.forEach((m, i) => { this.mastCut[i] = this.felled[m] ? this.mastBase[m] + 10 : 0; });
    this.holes = (1 - this.rigging) * 0.45;                            // the jibs suffer too
  }

  /**
   * A fire spreads unless enough hands fight it. A full crew puts out a small
   * one in a dozen seconds; a big one, or a fire in a ship that has lost most
   * of her people, keeps growing. If it reaches the magazine she blows up.
   */
  burn(dt) {
    if (this.fire <= 0) return;
    this.fire += (0.02 * this.fire - 0.0025 - 0.0175 * this.crewFrac) * dt;
    this.hull = Math.max(0, this.hull - 1.0 * this.fire * dt);
    if (Math.random() < this.fire * 0.08 * dt) this.crew = Math.max(0, this.crew - 1);
    if (Math.random() < dt * (2 + 10 * this.fire)) {
      const fx = Math.cos(this.heading), fy = Math.sin(this.heading), al = rand(-20, 15), ac = rand(-5, 5);
      air.push({
        x: this.x + fx * al - fy * ac, y: this.y + fy * al + fx * ac, z: 7, vx: WIND.x * 8, vy: WIND.y * 8, vz: rand(6, 12),
        r0: rand(1.2, 2), r1: rand(4, 7), life: rand(1.5, 2.5), age: 0, g: 0, drag: 0.6, smoke: true,
      });
      if (Math.random() < 0.5) air.push({ x: this.x + fx * al - fy * ac, y: this.y + fy * al + fx * ac, z: 6, vx: 0, vy: 0, vz: rand(4, 10), r0: 1.4, r1: 0.4, life: 0.5, age: 0, g: 0, col: [1, 0.55 + Math.random() * 0.3, 0.15] });
    }
    if (this.fire <= 0) {
      this.fire = 0;
      if (this === player) feedPush(this, 'Fire out');
    } else if (this.fire >= 1) {
      this.explode();
    }
  }

  /** The fire reaches the powder. */
  explode() {
    this.exploded = true;
    this.fire = 0; this.hull = 0; this.water = 100; this.sinking = true; this.foamRing = 0;
    loseHands(this, Math.round(this.crew * 0.6));
    for (const m of MASTS) if (!this.felled[m]) fell(this, m, Math.random() < 0.5 ? -1 : 1);
    this.wreck = null;
    burst(this.x, this.y, 8, [[1, 0.8, 0.3], [1, 0.5, 0.15], [0.3, 0.2, 0.13], [0.44, 0.28, 0.17]], 60, 90);
    for (let i = 0; i < 4; i++) splash(this.x + rand(-25, 25), this.y + rand(-10, 10));
    feedPush(this, 'The magazine went up!', true);
    if (this === player || Math.hypot(this.x - player.x, this.y - player.y) < 300) shake = 0.6;
  }

  /**
   * What the crew can mend at sea: the carpenter fishes the rudder and patches
   * the pumps (only so far: a proper refit needs the yard), the gunner gets
   * dismounted guns back on their carriages, and the wreck of a fallen mast is
   * cut away. Masts, hull and canvas wait for port.
   */
  repair(dt) {
    const w = this.crewFrac * (1 - this.fire);
    if (this.rudderHp < 60) this.rudderHp = Math.min(60, this.rudderHp + 1.2 * w * dt);
    if (this.pumpsHp < 70) this.pumpsHp = Math.min(70, this.pumpsHp + 1.5 * w * dt);
    if (this.gunsReady(-1) + this.gunsReady(1) < this.guns.length * 2) {
      this.remount += dt * w / 18;
      if (this.remount >= 1) {
        this.remount = 0;
        const side = this.gunsReady(-1) <= this.gunsReady(1) ? -1 : 1;
        const i = this.gunsUp[side].indexOf(false);
        if (i >= 0) { this.gunsUp[side][i] = true; if (this === player) feedPush(this, 'Gun remounted'); }
      }
    }
    if (this.wreck) {
      this.wreck.t += dt * w;
      if (this.wreck.t > 8) { this.wreck = null; if (this === player) feedPush(this, 'Wreckage cut away'); }
    }
  }

  /** A ball has struck the hull: roll what it did (see damage.js). */
  hitHull(ammo, hit, from) {
    const r = resolveHull(this, ammo, hit);
    report(this, from, r);
    return r;
  }

  /** A ball has gone through a mast's rigging: roll what it did. */
  hitRig(rig, ammo, hit, from) {
    const r = resolveRig(this, rig, ammo, hit);
    if (r.felled) {
      const fx = Math.cos(this.heading), fy = Math.sin(this.heading), side = this.wreck.side;
      const al = this.rigs.find((x) => x.part === r.felled)?.along ?? 0;
      for (let i = 0; i < 3; i++) splash(this.x + fx * (al + rand(-6, 6)) - fy * side * rand(14, 26), this.y + fy * (al + rand(-6, 6)) + fx * side * rand(14, 26));
      burst(this.x + fx * al, this.y + fy * al, 14, [[0.45, 0.3, 0.2], [0.96, 0.93, 0.84], [0.3, 0.2, 0.13]], 22, 30);
      this.kick += side * 0.12;
    }
    report(this, from, r);
    return r;
  }

  /** Grape or a ball skimming across the deck at head height. */
  sweepDeck(ammo, dist) {
    const n = loseHands(this, poisson(ammo.sweep * 0.6 * Math.max(0.4, 1.15 - dist / 260)));
    return n;
  }

  /** How far a part of the rig that starts `delay` (share of the stagger) late has got. */
  staggered(delay, out) {
    for (let i = 0; i < 2; i++) out[i] = ease(clamp(this.set[i] * (1 + STAGGER) - delay * STAGGER, 0, 1));
    return out;
  }

  /** Swing the yards and spanker to the wind, and place each rig on the hull. */
  trim(dt, t) {
    const rel = wrap(windAngle - this.heading);          // where the wind blows to, from the bow
    this.off = Math.PI - Math.abs(rel);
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
    this.flap = smoothstep(1.05, 0.6, this.off);
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading);
    this.staggered(RIG_DELAY.hull, this.deploy);
    if (this.felled.fore) this.deploy[0] = this.deploy[1] = 0;   // the jibs' stays went with the foremast
    for (const r of this.rigs) {
      r.x = this.x + fx * r.along; r.y = this.y + fy * r.along;
      this.staggered(r.delay, r.deploy);
      r.brace = approach(r.brace, this.brace, r.braceRate * dt);
      // the yards give a little to every gust, each in its own time
      const give = 0.03 * Math.sin(t * 1.1 + r.phase) * (0.4 + gust);
      r.heading = this.heading + (r.kind === 'square' ? r.brace + give : r.kind === 'foreaft' ? this.boom + give * 0.6 : 0);
      if (r.kind === 'flag') r.heading = windAngle + Math.PI;   // the pennant streams downwind
      r.tiltHeading = this.heading;
      r.roll = this.roll; r.pitch = this.pitch; r.lift = this.lift; r.flash = this.flash;
      r.flap = r.kind === 'flag' ? gust : Math.min(1, this.flap + 0.08 * gust);
    }
  }
  update(dt, t) {
    // battle sail sets group A, full sail adds group B; each runs out over SAIL_TIME
    const want = [this.sail >= 1 ? 1 : 0, this.sail >= 2 ? 1 : 0];
    for (let i = 0; i < 2; i++) {
      const step = dt / SAIL_TIME * this.hands;
      this.set[i] = want[i] > this.set[i] ? Math.min(want[i], this.set[i] + step) : Math.max(want[i], this.set[i] - step);
      this.sailing[i] = ease(this.set[i]);
    }
    // the anchor falls, its cable is veered out, and weighing heaves it in
    if (this.anchored) {
      if (!this.anchorAt) {
        this.drop = Math.min(1, this.drop + dt / (this.club ? ANCHOR_FALL * 0.5 : ANCHOR_FALL));
        if (this.drop >= 1) {
          const [hx, hy] = this.catheadPoint();
          this.anchorAt = { x: hx, y: hy };                 // it hits the water here and goes to the bottom
          this.cableOut = this.club ? CLUB_SCOPE : 2;
          splash(hx, hy);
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
        splash(hx, hy);
      }
    } else {
      this.drop = Math.max(0, this.drop - dt / ANCHOR_CAT);
      if (this.drop <= 0) this.bower = null;               // catted and fished: stowed
    }
    const moored = !!this.anchorAt;
    const club = this.club && this.anchorAt ? this.club : null;

    // the wind only drives the canvas that is set, and only as well as the point of sail allows;
    // at anchor the crew lets the sheets fly and she carries on with what way she has
    // shot-away canvas drives less, and water in the hold makes her sluggish
    const drive = (SAIL_SPEED[1] * this.sailing[0] + (SAIL_SPEED[2] - SAIL_SPEED[1]) * this.sailing[1])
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
      if (club.turned >= club.target || club.t > 3.5) this.cutCable();
    } else {
      if (moored) this.rideToAnchor(dt);
      this.heading += this.spin * dt;
    }
    const fx0 = Math.cos(this.heading), fy0 = Math.sin(this.heading);
    this.x += (fx0 * this.speed - fy0 * this.slip) * dt;
    this.y += (fy0 * this.speed + fx0 * this.slip) * dt;
    this.damage(dt);

    // the hull heels out of a turn and rides the swell
    const swell = 0.5 + way * 0.6;
    const heel = -this.rudder * way * 0.2 - this.spin * 0.25 + (this.wreck ? this.wreck.side * 0.05 : 0) + this.water / 100 * 0.09 + (this.sinking ? this.sunk * 0.02 : 0) + Math.sin(t * 1.15 + this.phase) * 0.035 * swell + this.kick;
    this.roll += (heel - this.roll) * (1 - Math.exp(-dt * 4));
    this.pitch = Math.sin(t * 1.6 + this.phase * 2) * 0.03 * swell;
    this.lift = Math.sin(t * 1.6 + this.phase * 2 + 1.2) * 0.7;
    this.kick *= Math.exp(-dt * 5);
    this.flash *= Math.exp(-dt * 14);
    this.trim(dt, t);
    this.reload = Math.max(0, this.reload - dt);
    this.anchorHide = ['starboard', 'port'].map((n) => (this.anchors[n].lost || (this.bower === n && this.drop > 0) ? 1 : 0));

    // wake: foam is left behind on the water, it does not follow the ship
    this.wake += (this.sinking ? 0 : this.speed) * dt;
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading), rx = -fy, ry = fx;
    while (this.wake > 2.2) {
      this.wake -= 2.2;
      for (const side of [-1, 1]) {
        // two churning streams off the stern that spread into a V
        const j = side * rand(1.5, 5.5), drift = side * rand(1.5, 5) * (0.5 + way);
        foam.push({
          x: this.x - fx * 29 + rx * j, y: this.y - fy * 29 + ry * j,
          vx: rx * drift, vy: ry * drift,
          r0: 2.4, r1: 8.5, life: 4.5 + way * 4.5, age: 0, k: 0.20 + way * 0.20, drag: 0.25,
        });
        // the bow wave peeling away down each side
        const out = (6 + this.speed * 0.24) * rand(0.55, 1.3);
        foam.push({
          x: this.x + fx * 25 + rx * side * 2, y: this.y + fy * 25 + ry * side * 2,
          vx: rx * side * out - fx * 3, vy: ry * side * out - fy * 3,
          r0: 1.8, r1: 4.6, life: 2.2 + way * 2.4, age: 0, k: 0.34 + way * 0.34, drag: 0.6,
        });
      }
    }
  }
}

function fireBroadsides(ship, sides = [-1, 1]) {
  if (ship.reload > 0 || ship.sinking) return;
  if (sides.every((s) => !ship.gunsReady(s))) { if (ship === player) toast('No guns left on that side'); return; }
  ship.reload = ship.reloadTime / ship.hands;
  for (const side of sides) {
    ship.guns.forEach((along, i) => {
      if (ship.gunsUp[side][i]) pending.push({ ship, side, along, t: i * 0.055 + rand(0, 0.05) });
    });
  }
}

function shoot(ship, side, along) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading), rx = -fy, ry = fx;
  const x = ship.x + fx * along + rx * side * 12, y = ship.y + fy * along + ry * side * 12;
  const ammo = AMMO[ship.ammo];
  for (let k = 0; k < ammo.n; k++) {
    const spread = rand(-ammo.spread, ammo.spread), out = ammo.speed * rand(0.94, 1.06);
    balls.push({
      x, y, z: 5.5, x0: x, y0: y,
      vx: fx * (ship.speed + spread) + rx * side * out, vy: fy * (ship.speed + spread) + ry * side * out,
      vz: rand(ammo.vz[0], ammo.vz[1]), from: ship, ammo,
    });
  }
  air.push({ x, y, z: 5.5, vx: 0, vy: 0, vz: 0, r0: 3.2, r1: 1.5, life: 0.08, age: 0, col: [1, 0.78, 0.3], g: 0 });
  for (let i = 0; i < 4; i++) {
    const s = rand(12, 55);
    air.push({
      x: x + rx * side * rand(0, 3), y: y + ry * side * rand(0, 3), z: 5.5 + rand(-1, 1.5),
      vx: rx * side * s + WIND.x * 6 + rand(-6, 6), vy: ry * side * s + WIND.y * 6 + rand(-6, 6), vz: rand(1, 7),
      r0: rand(1.5, 2.4), r1: rand(3.2, 5), life: rand(0.8, 1.6), age: 0, g: 0, drag: 2.2, smoke: true,
    });
  }
  ship.flash = 1;
  ship.kick -= side * 0.012;
  if (ship === player) shake = 0.16;
}

function splash(x, y) {
  for (let i = 0; i < 7; i++) {
    const a = rand(0, TAU), s = rand(3, 9);
    foam.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r0: 1.5, r1: 4.5, life: rand(1, 1.8), age: 0, k: 1, drag: 1.2 });
  }
  for (let i = 0; i < 7; i++) {
    const a = rand(0, TAU), s = rand(2, 12);
    air.push({
      x, y, z: 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(22, 42),
      r0: rand(0.8, 1.4), r1: 0.7, life: 1.4, age: 0, col: i % 2 ? [0.93, 0.98, 0.96] : [0.64, 0.87, 0.9], g: GRAVITY, water: true,
    });
  }
}

function burst(x, y, z, cols, n, up) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, TAU), s = rand(8, 34);
    air.push({
      x, y, z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: rand(up * 0.4, up),
      r0: rand(0.8, 1.5), r1: 0.7, life: 1.2, age: 0, col: cols[i % cols.length], g: GRAVITY, water: true,
    });
  }
  for (let i = 0; i < 4; i++) {
    air.push({
      x, y, z: z + 1, vx: rand(-8, 8) + WIND.x * 6, vy: rand(-8, 8) + WIND.y * 6, vz: rand(3, 9),
      r0: 2, r1: rand(3.5, 5.5), life: rand(0.7, 1.3), age: 0, g: 0, drag: 2, smoke: true,
    });
  }
}

function buildWorld(tex) {
  const rigsOf = (name) => Object.values(tex).filter((t) => t.meta.parent === name);
  player = new Ship(tex.ship, rigsOf('ship'), -175, -78, 0.42);
  player.sail = 1;
  player.set = [1, 0];
  player.speed = SAIL_SPEED[1];
  merchant = new Ship(tex.merchant, rigsOf('merchant'), -520, -250, 0.3);
  merchant.sail = 2;
  merchant.set = [1, 1];
  merchant.maxSpeed = 0.62;
  merchant.speed = SAIL_SPEED[2] * 0.62;
  merchant.helm = 0.17;
  merchant.reloadTime = 4.5;
  merchant.guns = [-3.7, 1.3, 6.3];       // a lightly armed trader
  merchant.resetParts();
  ships.push(player, merchant);
  stacks.push(player, merchant, ...player.rigs, ...merchant.rigs);
  for (const s of ships) s.trim(0, 0);

  const place = (name, x, y, heading) => {
    const t = tex[name], land = name.startsWith('island');
    stacks.push({ tex: t, x, y, heading, ao: land ? 0 : 3, shallows: land, foamRing: land ? 0 : 0.42 });
    obstacles.push({ x, y, r: t.w / 2 * (land ? 0.8 : 0.55) });
  };
  place('island_a', 150, -118, 1.1);
  place('rocks_1', 60, 128, 0.4);
  place('rocks_0', -205, 80, 2.0);
  place('island_c', -330, 260, 3.0);
  place('rocks_2', 330, 70, 5.0);

  // a scattering of islands further out, the same every time
  let seed = 1337;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const kinds = ['island_a', 'island_b', 'island_b', 'island_c', 'island_c', 'rocks_0', 'rocks_1', 'rocks_2'];
  for (let i = 0, tries = 0; i < 70 && tries < 4000; tries++) {
    const a = rnd() * TAU, d = 420 + rnd() * 3200;
    const x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (obstacles.some((o) => Math.hypot(o.x - x, o.y - y) < 300)) continue;
    place(kinds[Math.floor(rnd() * kinds.length)], x, y, rnd() * TAU);
    i++;
  }
}

function collide(ship) {
  const fx = Math.cos(ship.heading), fy = Math.sin(ship.heading);
  for (const off of [-22, 0, 22]) {
    const px = ship.x + fx * off, py = ship.y + fy * off;
    for (const o of obstacles) {
      const dx = px - o.x, dy = py - o.y, d = Math.hypot(dx, dy), min = o.r + 8;
      if (d < min && d > 0.001) {
        ship.x += dx / d * (min - d);
        ship.y += dy / d * (min - d);
        ship.speed *= 0.9;
        ship.heading += Math.sign(fx * dy - fy * dx || 1) * off * 0.0006;   // slide off rather than stick
      }
    }
  }
}

/** Put a ship back as new: sound hull, full crew, both anchors. */
function refit(ship, x, y, heading) {
  Object.assign(ship, {
    x, y, heading, speed: 0, slip: 0, spin: 0, rudder: 0, hull: 100, crew: CREW_MAX, water: 0, leak: 0,
    sinking: false, sunk: 0, gone: false, anchored: false, anchorAt: null, bower: null, club: null, drop: 0,
    cableOut: 0, aggro: false, foamRing: 0.3, reload: 0,
  });
  ship.anchors.starboard.lost = ship.anchors.port.lost = false;
  ship.resetParts();
  ship.trim(0, 0);
}

let respawnAt = { player: 0, merchant: 0 };
function respawn(dt) {
  for (const [key, ship] of [['player', player], ['merchant', merchant]]) {
    if (!ship.sinking) { respawnAt[key] = 0; continue; }
    respawnAt[key] += dt;
    if (key === 'player' && respawnAt[key] > 6) {
      refit(player, -175, -78, 0.42);
      player.sail = 1; player.set = [1, 0];
      toast('A fresh ship, a fresh crew');
    }
    if (key === 'merchant' && respawnAt[key] > 20) {
      // a new merchantman comes over the horizon, upwind of the player
      const a = windAngle + Math.PI + rand(-0.8, 0.8);
      refit(merchant, player.x + Math.cos(a) * 420, player.y + Math.sin(a) * 420, windAngle + rand(-0.5, 0.5));
      merchant.sail = 2; merchant.set = [1, 1]; merchant.helm = 0.17;
    }
  }
}

/**
 * The merchantman sails in circles until fired on. Then she runs off downwind
 * and fires back whenever the player is on her beam and in range.
 */
function steerMerchant(dt) {
  const m = merchant;
  if (m.sinking || !m.aggro || player.sinking) { if (!m.aggro) m.helm = 0.17; return; }
  m.helm = clamp(wrap(windAngle + 0.6 - m.heading) * 2, -1, 1);
  const fx = Math.cos(m.heading), fy = Math.sin(m.heading);
  const dx = player.x - m.x, dy = player.y - m.y, d = Math.hypot(dx, dy);
  const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;
  if (d < 150 && Math.abs(al) < 28) {
    if (m.reload <= 0) m.ammo = d < 70 ? 'grape' : (player.rigging > 0.6 && Math.random() < 0.35 ? 'chain' : 'round');
    fireBroadsides(m, [Math.sign(ac)]);
  }
}

// ---------------------------------------------------------------------------
// Update
// ---------------------------------------------------------------------------
function update(dt, t) {
  windAngle = WIND_BASE + 0.35 * Math.sin(t / 70) + 0.15 * Math.sin(t / 23 + 1);
  WIND.x = Math.cos(windAngle); WIND.y = Math.sin(windAngle);
  player.helm = (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0);
  const want = (held.has('camRight') ? 1 : 0) - (held.has('camLeft') ? 1 : 0) + (touched ? 0 : 0.07);
  cam.spin += (want * 1.5 - cam.spin) * (1 - Math.exp(-dt * 8));
  cam.angle += cam.spin * dt;

  for (const s of ships) { if (!s.gone) { s.update(dt, t); if (!s.sinking) collide(s); } }
  steerMerchant(dt);
  respawn(dt);
  cam.x = player.x; cam.y = player.y;

  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i];
    if ((p.t -= dt) <= 0) { shoot(p.ship, p.side, p.along); pending.splice(i, 1); }
  }

  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.vz -= GRAVITY * dt;
    let hit = false;
    for (const s of ships) {
      if (s === b.from || s.gone) continue;
      const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
      const dx = b.x - s.x, dy = b.y - s.y;
      const al = dx * fx + dy * fy, ac = -dx * fy + dy * fx;     // along the ship, and across it
      const top = (al < -18 ? 12 : 8) - s.sunk;                   // the poop stands higher
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const imp = { al, ac, z: b.z, top, dist: Math.hypot(b.x - b.x0, b.y - b.y0), dirAl: (b.vx * fx + b.vy * fy) / sp };
      const aboard = Math.abs(al) < 30 && Math.abs(ac) < 9;
      if (aboard && b.z >= top && b.z < top + 4 && b.swept !== s) {
        // skimming across the deck at head height: it carries on, but not through everyone
        b.swept = s;
        const n = s.sweepDeck(b.ammo, imp.dist);
        if (n) report(s, b.from, { killed: n, events: [] });
      }
      if (aboard && b.z < top) {
        s.hitHull(b.ammo, imp, b.from);
        burst(b.x, b.y, b.z, [[0.44, 0.28, 0.17], [0.78, 0.63, 0.42], [0.3, 0.2, 0.13]], 9, 40);
        s.kick += Math.sign(-(b.vx * -fy + b.vy * fx)) * 0.05;
        s.flash = 0.5;
        hit = true;
      } else if (b.z >= top && b.z < 34 - s.sunk && Math.abs(ac) < 13) {
        const rig = s.rigs.find((r) => !r.felled && ((r.kind === 'square' && Math.abs(al - r.along) < 7)
          || (r.kind === 'foreaft' && al < r.along - 2 && al > r.along - 28 && Math.abs(ac) < 6)));
        if (rig) {
          s.hitRig(rig, b.ammo, imp, b.from);
          burst(b.x, b.y, b.z, [[0.96, 0.93, 0.84], [0.86, 0.8, 0.66], [0.45, 0.3, 0.2]], 7, 18);
          hit = true;
        }
      }
      if (hit) {
        if (b.from === player && s !== player) s.aggro = true;
        break;
      }
    }
    if (!hit) {
      for (const o of obstacles) {
        if (b.z < 9 && Math.hypot(b.x - o.x, b.y - o.y) < o.r * 0.95) {
          burst(b.x, b.y, b.z, [[0.92, 0.85, 0.62], [0.55, 0.57, 0.62], [0.3, 0.56, 0.32]], 7, 34);
          hit = true;
          break;
        }
      }
    }
    if (!hit && b.z <= 0) { splash(b.x, b.y); hit = true; }
    if (hit) balls.splice(i, 1);
  }

  for (let i = foam.length - 1; i >= 0; i--) {
    const f = foam[i];
    f.age += dt;
    if (f.age >= f.life) { foam[i] = foam[foam.length - 1]; foam.pop(); continue; }
    f.x += f.vx * dt; f.y += f.vy * dt;
    if (f.drag) { const k = Math.exp(-dt * f.drag); f.vx *= k; f.vy *= k; }
  }
  for (let i = air.length - 1; i >= 0; i--) {
    const p = air[i];
    p.age += dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.vz -= p.g * dt;
    if (p.drag) { const k = Math.exp(-dt * p.drag); p.vx *= k; p.vy *= k; }
    if (p.age >= p.life || p.z < 0) {
      if (p.water && p.z < 0) foam.push({ x: p.x, y: p.y, vx: 0, vy: 0, r0: 1, r1: 2.6, life: 0.8, age: 0, k: 0.8 });
      air[i] = air[air.length - 1]; air.pop();
    }
  }
  shake = Math.max(0, shake - dt);
}

// ---------------------------------------------------------------------------
// Draw
// ---------------------------------------------------------------------------
const foamBatch = new DiscBatch(), shadowBatch = new DiscBatch(), airBatch = new DiscBatch(), cableBatch = new DiscBatch();
const cablePts = [];
const SMOKE = [[0.97, 0.95, 0.9], [0.86, 0.84, 0.8], [0.7, 0.69, 0.68], [0.55, 0.55, 0.57]];

function draw(renderer, t) {
  foamBatch.clear(); shadowBatch.clear(); airBatch.clear(); cableBatch.clear();
  cam.cos = Math.cos(cam.angle); cam.sin = Math.sin(cam.angle);
  const W = renderer.w, H = renderer.h;

  for (const f of foam) {
    const [x, y] = renderer.project(cam, f.x, f.y);
    if (x < -12 || y < -12 || x > W + 12 || y > H + 12) continue;
    const a = f.age / f.life, r = f.r0 + (f.r1 - f.r0) * Math.sqrt(a);
    foamBatch.add(x, y, r, r * SQUASH, 0, f.k * Math.pow(1 - a, 1.3), 0, 1);
  }
  for (const b of balls) {
    const [x, y] = renderer.project(cam, b.x, b.y, b.z);
    const br = b.ammo.r;
    airBatch.add(Math.round(x) + 0.5, Math.round(y) + 0.5, br, br, 0.1, 0.1, 0.13, 0.6);
    const [sx, sy] = renderer.project(cam, b.x - SUN.x * b.z * SHADOW_LEN, b.y - SUN.y * b.z * SHADOW_LEN);
    shadowBatch.add(sx, sy, 1.6, 1.6 * SQUASH, 1, 0, 0, 1);
  }
  for (const p of air) {
    const [x, y] = renderer.project(cam, p.x, p.y, p.z);
    const a = p.age / p.life;
    let r = p.r0 + (p.r1 - p.r0) * Math.sqrt(a);
    let col = p.col;
    if (p.smoke) {
      col = SMOKE[Math.min(3, Math.floor(a * 4.4))];
      if (a > 0.6) r *= 1 - (a - 0.6) / 0.4 * 0.85;       // puffs shrink away instead of fading
      const [sx, sy] = renderer.project(cam, p.x - SUN.x * p.z * SHADOW_LEN, p.y - SUN.y * p.z * SHADOW_LEN);
      if (a < 0.5) shadowBatch.add(sx, sy, r, r * SQUASH, 1, 0, 0, 1);
    }
    airBatch.add(x, y, r, r, col[0], col[1], col[2], 0.6);
    if (p.smoke && r > 1.6) {                             // a lit cap on the sunward side of each puff
      const hi = SMOKE[Math.max(0, Math.min(3, Math.floor(a * 4.4)) - 1)];
      airBatch.add(x - r * 0.28, y - r * 0.3, r * 0.62, r * 0.62, hi[0] * 1.03, hi[1] * 1.03, hi[2] * 1.03, 0.6);
    }
  }

  // anchor cables: alpha carries the height so they pass behind or in front of the hull
  const dot = realWater ? 0.42 : 0.62;
  for (const s of ships) {
    cablePts.length = 0;
    s.cablePoints(cablePts);
    for (const [x, y, z, kind] of cablePts) {
      const [sx, sy] = renderer.project(cam, x, y, z);
      const c = kind ? [0.17, 0.18, 0.21] : (Math.floor(z * 2) % 3 ? [0.8, 0.68, 0.48] : [0.66, 0.55, 0.38]);
      cableBatch.add(sx, sy, dot * (kind ? 1.4 : 1), dot * (kind ? 1.4 : 1), c[0], c[1], c[2], z);
    }
  }

  const k = shake > 0 ? shake / 0.16 : 0;
  renderer.render({
    cam, time: t, sun: SUN, wind: SWELL, stacks, realWater, waterDetail,
    foam: foamBatch, shadows: shadowBatch, air: airBatch, cable: cableBatch,
    shake: { x: Math.round(Math.sin(t * 90) * 1.2 * k), y: Math.round(Math.cos(t * 70) * 1.2 * k) },
  });
}

/** Lose up to n hands; returns how many were lost. */
function loseHands(ship, n) {
  n = Math.min(n, ship.crew);
  ship.crew -= n;
  return n;
}

// The hit feed: what the player's shots did to the enemy (gold) and what the enemy's did to her (red).
// Hits in the same broadside are merged: "Gun dismounted ×2", "5 crew down".
const feed = [];
const FEED_LIFE = 7;
let feedDirty = true;
function feedPush(target, text, big = false, n = 0) {
  const us = target === player;
  const now = performance.now() / 1000;
  const same = feed.find((f) => f.us === us && f.key === text && now - f.t < 1.6);
  if (same) { same.count++; same.n += n; same.t = now; same.big ||= big; }
  else feed.unshift({ us, key: text, count: 1, n, t: now, big });
  if (feed.length > 7) feed.length = 7;
  feedDirty = true;
}
/** Put what a hit did in the feed, if the player was involved. */
function report(target, from, r) {
  if (target !== player && from !== player) return;
  for (const e of r.events) feedPush(target, e.text, e.big);
  if (r.killed) feedPush(target, 'crew down', false, r.killed);
}
function drawFeed() {
  const now = performance.now() / 1000;
  while (feed.length && now - feed[feed.length - 1].t > FEED_LIFE) { feed.pop(); feedDirty = true; }
  if (!feedDirty) return;
  feedDirty = false;
  hud.feed.hidden = !feed.length;
  hud.feed.replaceChildren(...feed.map((f) => {
    const d = document.createElement('div');
    d.className = (f.us ? 'us' : 'foe') + (f.big ? ' big' : '');
    const text = f.key === 'crew down' ? `${f.n} ${f.us ? 'of ours' : 'of theirs'} down` : f.key + (f.count > 1 ? ` \u00d7${f.count}` : '');
    d.textContent = (f.us ? '\u25c2 ' : '\u25b8 ') + text;
    return d;
  }));
}

let toastTimer = 0;
function toast(text) {
  hud.toast.textContent = text;
  hud.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { hud.toast.hidden = true; }, 2600);
}

const bar = (el, v) => { el.style.width = Math.round(clamp(v, 0, 100)) + '%'; };
let damageState = '', foeState = '';
function drawDamage(renderer) {
  const p = player;
  const st = [p.hull, p.rigging * 100, p.water, p.crew, p.ammo, p.anchors.starboard.lost, p.anchors.port.lost,
    p.rudderHp, p.pumpsHp, p.fire * 100, p.gunsReady(1), p.gunsReady(-1)].map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(':');
  if (st !== damageState) {
    damageState = st;
    bar(hud.hull, p.hull); bar(hud.rig, p.rigging * 100); bar(hud.hold, p.water);
    hud.hold.closest('#damage').classList.toggle('warn', p.water > 1);
    bar(hud.rudderBar, p.rudderHp); bar(hud.pumpBar, p.pumpsHp); bar(hud.fireBar, p.fire * 100);
    hud.hold.closest('#damage').classList.toggle('burning', p.fire > 0);
    hud.guns.textContent = `P${p.gunsReady(1)} \u00b7 S${p.gunsReady(-1)}`;
    hud.crew.textContent = p.crew;
    hud.ammo.textContent = AMMO[p.ammo].name;
    hud.anchors.textContent = '\u2693'.repeat(['starboard', 'port'].filter((n) => !p.anchors[n].lost).length) || 'none';
  }
  // the merchantman's state floats over her once there is a fight
  const m = merchant;
  const show = (m.aggro || m.hull < 100) && !m.gone;
  hud.foe.hidden = !show;
  if (!show) return;
  const [x, y] = renderer.project(cam, m.x, m.y, 66 - Math.min(m.sunk, 66));
  const k = renderer.scale / Math.min(window.devicePixelRatio || 1, 2);
  hud.foe.style.transform = `translate(${Math.round(x * k)}px, ${Math.round(y * k)}px) translate(-50%, -100%)`;
  const fs = [m.hull, m.rigging * 100, m.crew, m.fire > 0].map((v) => (typeof v === 'number' ? Math.round(v) : v)).join(':');
  if (fs !== foeState) {
    foeState = fs;
    bar(hud.foeHull, m.hull); bar(hud.foeRig, m.rigging * 100);
    hud.foeCrew.textContent = m.sinking ? 'Sinking' : m.crew + ' crew' + (m.fire > 0 ? ' \u00b7 afire' : '');
  }
}

let hudState = '', arrowDeg = null;
function drawHud() {
  // the wind arrow, as the wind looks from where the camera is
  const a = windAngle - cam.angle;
  const deg = Math.round(Math.atan2(Math.sin(a) * SQUASH, Math.cos(a)) * 180 / Math.PI);
  if (deg !== arrowDeg) { arrowDeg = deg; hud.windArrow.style.transform = `rotate(${deg}deg)`; }
  const knots = Math.round(player.speed / 5);
  const p = player;
  const anchor = p.anchored ? (p.anchorAt && p.cableOut >= SCOPE - 0.5 ? 'At anchor' : 'Letting go') : (p.drop > 0 ? 'Weighing anchor' : '');
  const state = p.sail + ':' + knots + ':' + realWater + ':' + pointOfSail(p.off) + ':' + anchor;
  if (state === hudState) return;
  hudState = state;
  hud.sails.textContent = ['Furled', 'Battle sails', 'Full sail'][player.sail];
  hud.pips.forEach((el, i) => el.classList.toggle('on', i < player.sail));
  hud.speed.textContent = knots + ' kn';
  hud.water.textContent = realWater ? 'Water: 3D' : 'Water: pixel';
  hud.pos.textContent = anchor ? '' : pointOfSail(player.off);
  hud.anchor.textContent = anchor;
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load ' + src));
    img.src = src;
  });
}

async function boot() {
  const renderer = new Renderer(canvas);
  const names = Object.keys(manifest);
  const url = (f) => new URL(f, document.baseURI).href;
  const tex = {};
  await Promise.all(names.map(async (n) => {
    const m = manifest[n];
    const [img, nrm, tags] = await Promise.all([
      loadImage(url(m.file)), loadImage(url(m.normals)), m.tags ? loadImage(url(m.tags)) : null,
    ]);
    tex[n] = renderer.texture(img, m, nrm, tags);
  }));
  buildWorld(tex);
  hud.msg.hidden = true;

  let last = performance.now(), t = 0, slow = 1 / 60, lastDrop = last;
  // start with a wake already trailing behind the ships
  for (let i = 0; i < 240; i++) { t += 1 / 30; update(1 / 30, t); }
  cam.angle = 0; cam.spin = 0;

  const frame = (now) => {
    const raw = (now - last) / 1000;
    const dt = Math.min(0.05, raw);
    last = now;
    // if the 3D water is too heavy for this machine, shed wave detail a step at a time
    if (realWater && raw < 0.5) {
      slow = slow * 0.97 + raw * 0.03;
      if (slow > 1 / 38 && waterDetail > 8 && !window.__lockDetail && now - lastDrop > 2500) { waterDetail -= 3; lastDrop = now; slow = 1 / 60; }
    }
    t += dt;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // zoom levels where the ship's half-size pixels land on whole screen pixels (bar the smallest)
    const want = canvas.clientHeight * dpr / 250;
    let base = 0;
    SCALES.forEach((k, i) => { if (Math.abs(k - want) < Math.abs(SCALES[base] - want)) base = i; });
    renderer.resize(SCALES[clamp(base + zoomSteps, 0, SCALES.length - 1)]);
    update(dt, t);
    draw(renderer, t);
    drawHud();
    drawDamage(renderer);
    drawFeed();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  window.__game = { player, merchant, cam, renderer, ships, held, actions, wind: () => windAngle, step: update, polar, feed, balls };   // handy in the console
}

boot().catch((err) => {
  console.error(err);
  hud.msg.hidden = false;
  hud.msg.textContent = err.message;
});
