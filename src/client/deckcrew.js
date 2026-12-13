/**
 * A ship's company on her deck: the figures of a fight (men.js) cut a size
 * smaller, so that a man is in proportion to the hull he stands on and is
 * made of voxels the size of hers. A hull's art has nobody aboard; its
 * manifest entry lists where her people stand (crew: tools/build_assets.py),
 * and a DeckCrew stands a figure at each place:
 *
 *  - her captain at the wheel, or standing aft where she has none;
 *  - a lookout in a mast's top, looking about, gone if that mast is;
 *  - her hands, who stand, talk and pace what clear deck they have. They
 *    serve the guns of a side that is loading, haul when her sails are going
 *    up or coming in, and turn on boarders with a cutlass;
 *  - in a war canoe, a paddler at each of her paddles (the view's oarRig),
 *    sitting facing her bow and paddling in time with the stroke the view
 *    draws. A paddle with nobody at it is not drawn (view.oarsManned).
 *
 * Fewer are seen as her crew falls (mustered), the captain last; nobody is
 * left on a ship with no crew. They are dressed by whom she sails for
 * (companyOf): the navy's and a merchantman's hands in caps, pirates in
 * scarves and sashes, a navy captain in a blue coat.
 *
 * A DeckCrew belongs to a ShipView (view.js), which moves it each frame and
 * draws its stacks with her own. No DOM here: the stacks come from a Crowd.
 */
import manifest from '../../assets/manifest.js';
import { dressed, armed } from './men.js';

const SLOPS = { white: '#ece8de', red: '#be342e', blue: '#405c96', dark: '#28242c' };
const SKIN = ['#d9a070', '#c98d5a', '#a8693e', '#7a4a2a', '#e6b88e'];
const HAIR = ['#2a1e18', '#4a3020', '#1e1a1c', '#1e1a1c', '#7a5230'];
// a stroke of a fight, a frame at a time: on guard, up, down, through
const STROKE = [0, 0, 1, 2, 3, 0, 0, 0, 1, 2, 3, 0];
const PACE = 2.2;                      // art px a second, walking the deck
const QUARTER = Math.PI / 2, TAU = Math.PI * 2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Whose people they are, to look at: 'navy' (the Crown's and a garrison's), 'merchant' or 'pirate' (anyone else). */
export const companyOf = (ship) => (ship.faction === 'crown' || ship.faction === 'garrison' ? 'navy' : ship.faction === 'trade' ? 'merchant' : 'pirate');

/** How many of a ship's `places` are manned with `crew` of `crewMax` aboard: all with a full crew, one while anyone is left. */
export function mustered(places, crew, crewMax) {
  if (!(crew > 0) || places <= 0) return 0;
  return Math.max(1, Math.min(places, Math.ceil(places * crew / Math.max(1, crewMax))));
}

/**
 * How one of them is dressed. role: helm, captain, lookout or hand; shirt and
 * hat: colors by name, from the manifest; company: from companyOf; n: any
 * whole number, for his skin and hair.
 */
export function deckLook(role, shirt, hat, company, n = 0) {
  const base = { arm: 'none', skin: SKIN[n % SKIN.length], hair: HAIR[n % HAIR.length], beard: false, stripes: false, sash: null, small: true };
  if (role === 'helm' || role === 'captain') {
    const coat = company === 'navy' ? '#2e4a7a' : company === 'merchant' ? '#6a4a32' : SLOPS[shirt] || SLOPS.red;
    return dressed({ ...base, kind: 'pirate', shirt: coat, sleeve: coat, legs: company === 'navy' ? '#e9e2cf' : '#2e3048',
      hat: 'tricorne', hatCol: '#24222a', sash: company === 'merchant' ? null : '#c9a23a' }, {});
  }
  const cloth = SLOPS[shirt] || SLOPS.white, pirate = company === 'pirate';
  return dressed({ ...base, kind: 'sailor', shirt: cloth, sleeve: cloth,
    legs: company === 'navy' ? '#e0d8c4' : pirate ? '#3a2c22' : '#3a4258',
    hat: hat === 'dark' ? 'none' : pirate ? 'scarf' : 'cap', hatCol: SLOPS[hat] || SLOPS.red,
    sash: pirate && n % 2 ? '#b23a2e' : null }, {});
}

export class DeckCrew {
  /**
   * view: the ShipView they sail in (its ship, where she is, how she heels);
   * crowd: a Crowd (men.js), or anything with its stack(look, pose, frame, x, y, z, heading);
   * places: her manifest's crew, [across, forward, up, facing in degrees, role, shirt, hat, room aft, room forward].
   */
  constructor(view, crowd, places = manifest[view.ship.tex]?.crew || []) {
    this.view = view; this.crowd = crowd;
    places = withPaddlers(view.oarRig, places);
    this.stacks = [];                    // as of the last update
    let seed = (Math.imul(view.ship.id | 0, 2654435761) + 97) >>> 0;
    this.rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    this.hands = places.map(([ax, fw, up, face, role, shirt, hat, aft = 0, fore = 0, lock = -1], i) => ({
      i, ax, fw, up, role, shirt, hat, lock, lo: fw - aft, hi: fw + fore, face: face * Math.PI / 180, h: face * Math.PI / 180,
      n: Math.floor(this.rnd() * 1000), state: 'stand', until: this.rnd() * 6, to: fw, gone: 0, talk: false, look: null, blade: null,
    }));
    // who is missed first as her crew falls: the lookout comes down, then her hands one by one, her captain last
    const order = this.hands.filter((h) => h.role === 'hand' || h.role === 'paddler').sort((a, b) => a.n - b.n);
    this.hands.forEach((h) => { h.rank = h.role === 'lookout' ? this.hands.length - 1 : order.includes(h) ? 1 + order.indexOf(h) : 0; });
    this.company = null;
    this.fightSide = 0; this.fightUntil = -1;
    this.captainAshore = false;          // at anchor in her cove, with her captain walking the beach (haven.js)
  }

  /** They are boarded, or boarding: until a moment after `t`, her hands fight toward `side` (1 port, -1 starboard, as the sim counts). */
  fight(side, t) { this.fightSide = side; this.fightUntil = t + 0.4; }

  /** Move them on by dt seconds at time t (seconds, for the frames), and work out their stacks. */
  update(dt, t) {
    const v = this.view, s = v.ship, out = this.stacks;
    out.length = 0;
    if (!this.hands.length || s.gone) return out;
    const company = companyOf(s);
    if (company !== this.company) {
      this.company = company;
      for (const h of this.hands) { h.look = deckLook(h.role, h.shirt, h.hat, company, h.n); h.blade = null; }
    }
    const manned = mustered(this.hands.length, s.crew, s.crewMax);
    const fight = t < this.fightUntil ? this.fightSide : 0;
    const port = s.reloadPort > 0.05, stbd = s.reloadStbd > 0.05;
    const hauling = !!s.set && [0, 1].some((i) => Math.abs((s.sail > i ? 1 : 0) - s.set[i]) > 0.02);
    const sunk = v.sunk || 0, fx = Math.cos(v.heading), fy = Math.sin(v.heading);
    const stroke = Math.floor((((v.oarPhase || 0) % TAU) + TAU) % TAU / QUARTER) % 4;   // where the paddles are in their stroke
    const paddles = v.oarRig && this.hands.some((h) => h.lock >= 0) ? (v.oarsManned ||= new Set()) : null;
    paddles?.clear();
    for (const h of this.hands) {
      if (h.rank >= manned || h.up - sunk < 0.5) continue;              // not aboard any more, or his deck is awash
      if (h.lock >= 0) paddles.add(h.lock);
      if (this.captainAshore && h.rank === 0) continue;
      let look = h.look, pose = 'stand', frame = 0, want = h.face, busy = true;
      if (h.role === 'helm') pose = 'aim';                               // both hands to the wheel
      else if (h.role === 'lookout') {
        if (aloft(v, h.fw)?.sim?.felled) continue;                       // his mast has gone by the board
        want = Math.sin(t * 0.23 + h.n) * 1.3;
        if ((t * 0.11 + h.n * 0.37) % 1 < 0.12) { pose = 'talk'; frame = 1; }   // an arm out: something sighted
      } else if (h.role === 'captain') {
        if ((t * 0.07 + h.n * 0.37) % 1 < 0.3) { pose = 'talk'; frame = Math.floor(t * 1.5) % 2; }
      } else if (fight) {
        look = h.blade ||= armed(h.look, 'cutlass');
        pose = 'fight'; frame = STROKE[Math.floor(t * 9 + h.n) % STROKE.length]; want = fight * QUARTER;
      } else if (h.role === 'paddler') {
        pose = 'paddle'; frame = stroke + (h.ax < 0 ? 4 : 0); want = 0;   // his paddle on his right, or his left
      } else {
        // the guns of his own side, or of either for a hand amidships
        const side = h.ax < -1 ? 1 : h.ax > 1 ? -1 : port ? 1 : -1;
        if (side > 0 ? port : stbd) {
          pose = Math.floor(t * 2.2 + h.n) % 2 ? 'load' : 'aim'; want = side * QUARTER;
        } else if (hauling) {
          pose = Math.floor(t * 3 + h.n) % 2 ? 'load' : 'aim'; want = h.ax > 1 ? QUARTER : h.ax < -1 ? -QUARTER : 0;   // facing inboard
        } else busy = false;
      }
      if (h.role === 'hand') {
        if (busy) { h.state = 'stand'; h.until = Math.max(h.until, t + 1.5); h.talk = false; }
        else if (h.state === 'walk') {
          const d = h.to - h.fw, step = PACE * dt;
          if (Math.abs(d) <= step) { h.fw = h.to; h.state = 'stand'; h.until = t + 3 + this.rnd() * 6; h.talk = this.rnd() < 0.3; }
          else { h.fw += Math.sign(d) * step; h.gone += step; pose = 'walk'; frame = Math.floor(h.gone * 2) % 4; want = d > 0 ? 0 : Math.PI; }
        } else {
          if (t > h.until) {
            if (h.hi - h.lo >= 1 && this.rnd() < 0.65) { h.state = 'walk'; h.to = h.fw - h.lo > h.hi - h.fw ? h.lo : h.hi; h.talk = false; }
            else { h.until = t + 3 + this.rnd() * 6; h.talk = this.rnd() < 0.35; }
          }
          if (h.talk) { pose = 'talk'; frame = Math.floor(t * 1.5 + h.n) % 2; }
        }
      }
      h.h += wrap(want - h.h) * Math.min(1, dt * 6);
      // as far over as the deck under him is carried when she heels
      const lx = (-fy * v.roll + fx * v.pitch) * h.up, ly = (fx * v.roll + fy * v.pitch) * h.up;
      const st = this.crowd.stack(look, pose, frame, v.x + fx * h.fw + fy * h.ax + lx, v.y + fy * h.fw - fx * h.ax + ly,
        (v.lift || 0) + h.up - sunk, v.heading + h.h);
      st.roll = v.roll; st.pitch = v.pitch; st.tiltHeading = v.heading;
      out.push(st);
    }
    return out;
  }
}

/**
 * A war canoe is paddled (oars short enough to be paddles, as view.js has it): her hands become a paddler at each paddle
 * of her art, sitting a little inboard of it and aft of it on her bottom boards, dressed as her hands are. A xebec's long
 * sweeps are worked from below, so nobody is shown at them and her hands stay as they are.
 */
export function withPaddlers(oars, places) {
  const hands = places.filter((c) => c[4] === 'hand');
  if (!oars || oars.reach >= 6 || !hands.length) return places;
  const up = Math.min(...hands.map((c) => c[2]));
  return [...places.filter((c) => c[4] !== 'hand'), ...oars.locks.map(([al, ac], k) => {
    const side = Math.sign(ac) || 1, [, , , , , shirt, hat] = hands[k % hands.length];
    return [ac - side * 1.4, al - 0.8, up, 0, 'paddler', shirt, hat, 0, 0, k];
  })];
}

/** The rig whose mast stands nearest `fw` along her: the one a lookout there is in. */
function aloft(view, fw) {
  let best = null;
  for (const r of view.rigs || []) if (r.kind !== 'flag' && (!best || Math.abs(r.along - fw) < Math.abs(best.along - fw))) best = r;
  return best;
}
