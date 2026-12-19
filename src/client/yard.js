/**
 * Home: the captain's shipyard, where she lies between voyages.
 *
 * It is drawn as a voyage is: the sea, a shore the land shader paints (a crescent of beach between two headlands, the
 * country rising behind it), and on the shore sprite stacks at the ships' own scale. Her ship is hauled out on the
 * slip in the middle of it, on blocks, shored, staged along one side, with her bottom out of the water
 * (src/client/yardart.js builds the berth to her own hull). Round her stand the people she deals with, each at their
 * own place: Mara Vane's shed and sawpit beside the slip, Nessa Bell's tavern, Inez Salcedo's store, Elias Rook's
 * office and Old Tom's chandlery behind it, the storehouse (her stash) by the gun wharf, and the jetty with the boat
 * that takes her out on a voyage.
 *
 * Nobody walks about here. Each place is named where it stands; the pointer on one outlines it in gold and a click
 * opens it (a trader's wares, the stash, her ship's fitting, the voyages), and the panel at the side lists them all.
 * Q / E or a drag swings the view, WASD or the arrows move it a little, the wheel zooms.
 *
 * The same yard for every captain, laid out by hand below. Nothing here is sent to the server.
 */
import { TRADERS } from '../sim/traders.js';
import { SIDE_PEOPLE } from './sides.js';
import manifest from '../../assets/manifest.js';
import { packStack } from './voxstack.js';
import { PIECES, berth, RES } from './yardart.js';

// ---------------------------------------------------------------------------
// The ground: a chart of its own, and the mark that clears and levels the yard
// ---------------------------------------------------------------------------
/** The yard's own chart: cells of `cell` art px, gw by gh of them, and the point on its shore everything is laid out from. */
export const YARD = { cell: 8, gw: 320, gh: 288, x: 1280, y: 1200 };
/** The box round the shore point within which the yard's own coast and clearing are given to the land shader: corner, size. */
export const BOX = [-200, -180, 400, 320];
export const CLIMATE = { clime: [0.08, 1, -0.04], sea: [1, 1, 1] };   // the tropics (src/sim/maps.js CLIMATES)

/** How far seaward of the shore point the shore lies, `lx` art px across from it: a bay between two headlands. */
export function shoreAt(lx) {
  const a = Math.abs(lx);
  return 150 * Math.exp(-(((a - 330) / 130) ** 2)) + 10 * Math.sin(lx * 0.011 + 0.6) + 5 * Math.sin(lx * 0.031 + 2.0) - 9;
}
/** The distance to the shore at a point of the yard's world, in art px: negative ashore (as Chart.dist). */
export function coastDist(x, y) {
  const lx = x - YARD.x, s = shoreAt(lx), slope = (shoreAt(lx + 2) - shoreAt(lx - 2)) / 4;
  return (y - YARD.y - s) / Math.hypot(1, slope);
}
/** The chart's distance field as bytes (as Chart.bytes: 128 on the shore, two art px a step). */
export function chartBytes() {
  const { cell, gw, gh } = YARD, out = new Uint8Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) out[j * gw + i] = Math.max(0, Math.min(255, Math.round(128 + coastDist(i * cell, j * cell) / 2)));
  return out;
}
/** How cleared and level the ground is at a point of the yard's frame (across, seaward): 1 on the working ground. */
export function cleared(lx, ly) {
  const dx = Math.abs(lx) - 112, dy = Math.abs(ly + 60) - 60;
  const d = Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - 14;   // a rounded box
  const t = Math.max(0, Math.min(1, -d / 26));
  return t * t * (3 - 2 * t);
}
/** The mark: two bytes a px over the box, its coast (as the chart's bytes) and how cleared the ground is. */
export function markField() {
  const [x0, y0, w, h] = BOX, f = new Uint8Array(w * h * 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const lx = x0 + x + 0.5, ly = y0 + y + 0.5, i = (y * w + x) * 2;
    f[i] = Math.max(1, Math.min(255, Math.round(128 + coastDist(YARD.x + lx, YARD.y + ly) / 2)));
    f[i + 1] = Math.round(cleared(lx, ly) * 255);
  }
  return f;
}

// ---------------------------------------------------------------------------
// What stands where. All in the yard's frame: x across (east), y seaward (south), art px from the shore point.
// ---------------------------------------------------------------------------
const S = Math.PI / 2;                    // a piece facing the sea
/** Where the street meets the hard, and how far the trodden ground reaches from there. */
export const STREET = { x: 0, y: -78, r: 62 };
/** The way the view is turned on coming home: the shore running down the screen, her bow up and to the left. */
export const VIEW = 1.05;
/** The slip: where her stern lies, and the way her bow points (inland). */
export const SLIP = { x: 0, stern: -3, heading: -S };

/**
 * The places to click. kind: trader (id one of TRADERS), store, voyage or ship. piece: its building (yardart.js PIECES);
 * x, y: where it stands; z: how high its name floats, art px.
 */
export const PLACES = [
  { id: 'ship', kind: 'ship', name: 'Your ship', what: 'Equipment and cargo', z: 22 },
  { id: 'mara', kind: 'trader', piece: 'shed', x: -44, y: -32, z: 17, heading: 0 },
  { id: 'tom', kind: 'trader', piece: 'chandlery', x: -66, y: -90, z: 14, heading: 0.9 },
  { id: 'elias', kind: 'trader', piece: 'office', x: -25, y: -110, z: 20 },
  { id: 'nessa', kind: 'trader', piece: 'tavern', x: 24, y: -110, z: 19 },
  { id: 'inez', kind: 'trader', piece: 'provisions', x: 66, y: -88, z: 14, heading: 2.2 },
  { id: 'store', kind: 'store', piece: 'storehouse', x: 46, y: -40, z: 17, name: 'The storehouse', what: 'Your stash' },
  // the sides (src/sim/sides.js, src/client/sides.js): the Crown's agent, the Brethren's agent, and the Tally
  { id: 'crown', kind: 'side', piece: 'customs', x: 94, y: -34, z: 18, heading: S + 0.5 },
  { id: 'pirate', kind: 'side', piece: 'quarters', x: -98, y: -50, z: 14, heading: S - 0.4 },
  { id: 'board', kind: 'tally', piece: 'board', x: 0, y: -84, z: 12, name: 'The notice board', what: 'The Tally and your record' },
  { id: 'voyage', kind: 'voyage', piece: 'jetty', x: -84, y: 18, z: 9, name: 'The jetty', what: 'Choose a voyage', reach: [0, 14, 9] },
];
/** What only stands about: [piece, x, y, heading]. */
export const PROPS = [
  ['sawpit', -46, -70, 0],
  ['kettle', -30, -6, S],
  ['spars', 29, -64, -S],
  ['goods', -70, -14, S],
  ['goods', 84, -62, S + 0.5],
  ['boat', 74, -4, 2.8],
  ['guns', 30, -12, S],
];
/** Rocks off the headlands: [x, y, size, heading], of assets rocks_0..2. */
const ROCKS = [[-246, 96, 1, 0.3], [-214, 124, 0.7, 2.1], [262, 104, 1, 4.0], [236, 132, 0.6, 1.2], [-300, 150, 0.8, 5.0]];

const local = (lx, ly) => [YARD.x + lx, YARD.y + ly];
const title = (p) => (p.kind === 'trader' ? TRADERS[p.id].name : p.kind === 'side' ? SIDE_PEOPLE[p.id].name : p.name);
const sub = (p) => (p.kind === 'trader' ? TRADERS[p.id].role : p.kind === 'side' ? SIDE_PEOPLE[p.id].role : p.what);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Yard {
  /**
   * opts: { renderer, canvas, held, tex (the loaded art by name), makeView(loadout),
   *         actions: { trader(id), store(), voyages(), ship() } }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.active = false;
    this.scene = null;
    this.keys = new Set();
    this.hover = null;                 // the pointer, in client px (set by main.js)
    this.over = null;                  // the place it is on
    this.moored = null; this.mooredKey = '';
    this.berths = new Map();           // hull art -> its berth's stack, or 'wait' while her waterline is being read
    this.labels = document.createElement('div');
    this.labels.className = 'yard-labels';
    this.labels.hidden = true;
    this.canvas.after(this.labels);    // over the picture, under every panel
    this.labelEls = new Map();
  }

  /** The chart, the mark and every piece's stack: made the first time she comes home. */
  build() {
    const R = this.renderer;
    // a village's ground under it (siteGround in src/shaders.js): a street along the houses' fronts and a hard down to
    // the water under the slip, no river through it and no wood over it
    const sites = [[YARD.x + STREET.x, YARD.y + STREET.y, STREET.r, 2 + 0.25 * 0.999]];
    const chart = R.makeChart(chartBytes(), YARD.gw, YARD.gh, YARD.cell, { terrain: true, rough: 1, sites, ...CLIMATE });
    const stacks = {};
    for (const [name, make] of Object.entries(PIECES)) {
      const p = make(), s = packStack(p.vox.a, p.vox.W, p.vox.L, p.vox.H, { file: `yard ${name}`, res: RES });
      stacks[name] = { tex: R.texture(s.image, s.meta, s.normals), pick: p.pick, high: p.vox.H / RES };
    }
    return { chart, stacks, field: markField(), flats: [[YARD.x, YARD.y, Math.cos(S), Math.sin(S), 1]] };
  }

  /** Come home: the yard's chart goes in for the sea's, and the view settles over the slip. */
  enter(cam) {
    if (!this.scene) this.scene = this.build();
    this.seaChart = this.renderer.chart;
    this.renderer.chart = this.scene.chart;
    this.active = true;
    this.center = local(6, -44);
    cam.x = this.center[0]; cam.y = this.center[1]; cam.spin = 0; cam.angle = VIEW;
    this.zoom = 0.4;                   // a little closer than at sea (main.js eases the view to it)
    this.pan = [0, 0];
    this.keys.clear();
    this.labels.hidden = false;
  }

  leave(cam) {
    if (this.seaChart) this.renderer.chart = this.seaChart;
    this.active = false;
    this.labels.hidden = true;
    this.over = null;
    cam.spin = 0;
  }

  /** What the land shader is to be told while she is here (renderer.render's flats, coveFields and coveBox). */
  land() { return { flats: this.scene.flats, coveFields: [this.scene.field], coveBox: BOX }; }

  /** A key went down: true if it was ours. */
  keyDown(e, actions) {
    const c = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE'].includes(c)) { this.keys.add(c); return true; }
    if (c === 'Enter' && e.target.closest?.('button, summary')) return false;
    if (e.repeat) return true;
    if (c === 'KeyH' || c === 'KeyV') actions.voyages();
    else if (c === 'KeyY') actions.yard();
    else if (c === 'KeyM') actions.map();
    else if (c === 'KeyF' || c === 'Enter') { if (this.over) this.use(this.over.id); else this.use('ship'); }
    else return false;
    return true;
  }
  keyUp(e) { this.keys.delete(e.code); }

  /** Open a place: a trader's wares, the stash, her ship's fitting, or the voyages. */
  use(id) {
    const p = PLACES.find((q) => q.id === id);
    if (!p) return;
    if (p.kind === 'trader') this.actions.trader(p.id);
    else if (p.kind === 'store') this.actions.store();
    else if (p.kind === 'ship') this.actions.ship();
    else if (p.kind === 'side' || p.kind === 'tally') this.actions.side(p.id);
    else this.actions.voyages();
  }

  update(dt, cam) {
    if (!this.scene) return;
    const k = this.keys;
    const right = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const down = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle);
    // the view moves about the yard, never far from the slip
    this.pan[0] = Math.max(-130, Math.min(130, this.pan[0] + (right * c - down * s) * 150 * dt));
    this.pan[1] = Math.max(-100, Math.min(110, this.pan[1] + (right * s + down * c) * 150 * dt));
    const f = 1 - Math.exp(-dt * 7);
    cam.x += (this.center[0] + this.pan[0] - cam.x) * f; cam.y += (this.center[1] + this.pan[1] - cam.y) * f;
    const want = (k.has('KeyE') || this.held?.has('camRight') ? 1 : 0) - (k.has('KeyQ') || this.held?.has('camLeft') ? 1 : 0);
    cam.spin += (want * 1.5 - cam.spin) * (1 - Math.exp(-dt * 8));
    cam.angle += cam.spin * dt;
    cam.cos = Math.cos(cam.angle); cam.sin = Math.sin(cam.angle);
    this.over = this.hover && !this.busy?.() ? this.placeAt(this.hover.x, this.hover.y, cam) : null;
    this.canvas.style.cursor = this.over ? 'pointer' : '';
    this.drawLabels(cam);
  }

  /** Where a place's middle is, in the world, and how high: its building's, or her ship's on the slip. */
  spot(p) {
    if (p.kind === 'ship') { const b = this.berthAt(); return [...local(SLIP.x, b.mid), 8]; }
    return [...local(p.x + (p.reach?.[0] || 0), p.y + (p.reach?.[1] || 0)), p.reach?.[2] ?? 5];
  }

  /** The place under a point of the canvas (client px), if any: the nearest whose building it is on. */
  placeAt(clientX, clientY, cam) {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2), R = this.renderer;
    const ax = (clientX - r.left) * dpr / R.scale, ay = (clientY - r.top) * dpr / R.scale;
    let best = null, bd = 1;
    for (const p of PLACES) {
      const reach = p.kind === 'ship' ? Math.max(12, this.berthAt().len * 0.5) : this.scene.stacks[p.piece]?.pick || 12;
      const [x, y, z] = this.spot(p), [sx, sy] = R.project(cam, x, y, z);
      const d = Math.hypot(ax - sx, (ay - sy) / 0.9) / (reach + (p.long ? 6 : 0));
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // the pointer: a drag swings the view, a click opens what it is on
  pressDown() { return false; }
  pressMove() {}
  pressUp() {}
  pressCancel() {}
  drag(dx, dy, cam) { cam.angle -= dx * 0.006; }
  click(clientX, clientY, cam) {
    const p = this.placeAt(clientX, clientY, cam);
    if (p) this.use(p.id);
  }

  /** Each place's name over it: its trader and what they do. The one the pointer is on stands out. */
  drawLabels(cam) {
    const R = this.renderer, r = this.canvas.getBoundingClientRect(), k = R.scale / Math.min(window.devicePixelRatio || 1, 2);
    for (const p of PLACES) {
      let el = this.labelEls.get(p.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'yard-label';
        el.innerHTML = `<b>${esc(title(p))}</b><small>${esc(sub(p))}</small>`;
        this.labels.append(el);
        this.labelEls.set(p.id, el);
      }
      const [x, y] = this.spot(p), z = p.kind === 'ship' ? this.berthAt().high : p.z;
      const [sx, sy] = R.project(cam, x, y, z);
      el.style.transform = `translate(${Math.round(r.left + sx * k)}px, ${Math.round(r.top + sy * k)}px) translate(-50%, -100%)`;
      el.classList.toggle('on', this.over === p);
      el.style.display = p.kind === 'ship' && this.over !== p ? 'none' : '';      // her own name only under the pointer: it would sit in her rigging
    }
  }

  /** What to draw a gold line round: the stacks of the place the pointer is on. */
  outline() {
    const p = this.over;
    if (!p || !this.drawn) return null;
    const stacks = p.kind === 'ship' ? this.drawn.ship : this.drawn.places.get(p.id);
    return stacks?.length ? { stacks } : null;
  }

  /**
   * Where her ship lies on the slip: { mid (her middle, seaward of the shore point: negative, she is ashore),
   * len (her length), lift (how high the berth holds her), high (her mastheads, about), stack (the berth's own) }.
   */
  berthAt() {
    const v = this.moored, m = v && manifest[v.ship.tex];
    const len = v ? v.ship.half * 2 : 40;
    const b = (v && this.berths.get(v.ship.tex)) || null, ready = b && b !== 'wait';
    return { len, mid: SLIP.stern - len / 2, lift: ready ? b.lift : 4.5, high: (m ? (m.count / (m.res || 1)) * 0.55 : 30) + 8, stack: ready ? b : null };
  }

  /** Read a hull's waterline from her art and build the berth to it. Until it is ready she sits on the slip without one. */
  wantBerth(art) {
    if (this.berths.has(art)) return;
    this.berths.set(art, 'wait');
    const m = manifest[art];
    if (!m) return;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = m.w; c.height = m.h;
      const g = c.getContext('2d', { willReadFrequently: true });
      const mask = new Uint8Array(m.w * m.h), cols = m.cols || m.count;
      // her lowest few slices, laid over one another: the waterline as she is drawn afloat
      for (let z = 0; z < Math.min(3, m.count); z++) {
        g.clearRect(0, 0, m.w, m.h);
        g.drawImage(img, (z % cols) * m.w, Math.floor(z / cols) * m.h, m.w, m.h, 0, 0, m.w, m.h);
        const d = g.getImageData(0, 0, m.w, m.h).data;
        for (let i = 0; i < mask.length; i++) if (d[i * 4 + 3] > 0) mask[i] = 1;
      }
      const b = berth(mask, m.w, m.h);
      if (!b) return;
      const s = packStack(b.vox.a, b.w, b.l, b.h, { file: `yard berth ${art}`, res: m.res || RES });
      this.berths.set(art, { tex: this.renderer.texture(s.image, s.meta, s.normals), lift: b.lift });
    };
    img.src = new URL(`../../${m.file}`, import.meta.url).href;
  }

  /** Everything to draw. ship: our sim ship (her loadout and damage). */
  stacks(base, ship, t, dt, wind) {
    const out = [], T = this.scene.stacks, places = new Map();
    const piece = (name, lx, ly, heading) => {
      const [x, y] = local(lx, ly);
      return { tex: T[name].tex, x, y, heading, ao: -1, shallows: false, foamRing: 0 };
    };
    for (const p of PLACES) {
      if (!p.piece) continue;
      const s = piece(p.piece, p.x, p.y, p.heading ?? S);
      out.push(s); places.set(p.id, [s]);
    }
    for (const [name, lx, ly, h] of PROPS) out.push(piece(name, lx, ly, h));
    for (const [i, [lx, ly, size, h]] of ROCKS.entries()) {
      const tex = this.tex?.[`rocks_${i % 3}`];
      if (tex) { const [x, y] = local(lx, ly); out.push({ tex, x, y, heading: h, size, ao: 3, shallows: false, foamRing: 0.42 }); }
    }
    // her own ship on the slip, as she is fitted and as battered as she is
    const mk = JSON.stringify(ship.loadout || ship.cls);
    if (mk !== this.mooredKey) {
      this.mooredKey = mk;
      this.moored = this.makeView(ship.loadout || ship.cls);
      if (this.moored.crew) this.moored.crew.captainAshore = true;
      this.wantBerth(this.moored.ship.tex);
    }
    const b = this.berthAt(), [sx, sy] = local(SLIP.x, b.mid), v = this.moored, m = v.ship;
    Object.assign(m, { x: sx, y: sy, heading: SLIP.heading, speed: 0, sail: 0, set: [0, 0] });
    for (const key of ['hull', 'masts', 'felled']) if (ship[key] !== undefined) m[key] = ship[key];
    for (const r of m.rigs) { const o = ship.rigs?.find((q) => q.name === r.name); if (o) { r.hp = o.hp; r.felled = o.felled; } }
    v.x = sx; v.y = sy; v.heading = SLIP.heading;
    v.animate(dt, t, { ...wind, speed: 0 });
    const bob = v.lift || 0, mine = [];
    if (b.stack) { const s = { tex: b.stack.tex, x: sx, y: sy, heading: SLIP.heading, ao: -1, shallows: false, foamRing: 0 }; out.push(s); mine.push(s); }
    // the sheer legs stand over her bow, wherever that comes on the slip
    out.push(piece('sheers', SLIP.x, SLIP.stern - b.len - 2, -S));
    for (const s of v.stacks) {
      // high and dry: no swell under her, no wash round her, and nothing of her in the water
      const d = Object.assign(Object.create(Object.getPrototypeOf(s)), s, { roll: 0, pitch: 0, lift: (s.lift || 0) - bob + b.lift, foamRing: 0, shallows: false, wake: 0 });
      out.push(d); mine.push(d);
    }
    this.drawn = { places, ship: mine };
    return out;
  }

  /** The panel at the side while at home: everything that can be done here, by name. */
  panel(profile, btn) {
    const b = profile.base;
    const merchants = PLACES.filter((p) => p.kind === 'trader').map((p) =>
      `<button data-place="${p.id}" class="place"><b>${esc(title(p))}</b><small>${esc(sub(p))}</small></button>`).join('');
    let html = '<h2>Your hideout</h2><p>Choose a building or your ship.</p>';
    html += '<button data-place="ship">Ship loadout</button><button data-place="store" class="alt">Storehouse</button>';
    if (b && (profile.ship.hull < b.patch || profile.ship.sailHealth < 1 || b.patch === 100 && profile.repair > 0)) {
      html += btn(profile.ship.hull < b.patch ? `Patch hull to ${b.patch}% · free` : 'Patch ship · free', { c: 'patch' });
    }
    // past what her own carpenters can do: the yard makes her whole, for a fee
    const cost = profile.repairCost || 0;
    if (cost > 0) html += btn(`Repair to 100% · ${cost} gold`, { c: 'inventory', action: 'repair' }, '', cost > profile.gold)
      + (cost > profile.gold ? `<p class="hint">Need ${cost - profile.gold} more gold</p>` : '');
    html += '<button data-party class="alt">Party: sail with friends</button>';
    html += '<button data-voyages class="crown">Choose a voyage (V)</button>';
    // the sections that fold open come last, so opening one never moves a button above it
    html += `<details class="yard-traders"><summary>Traders</summary><div class="places">${merchants}</div></details>`;
    const sides = PLACES.filter((p) => p.kind === 'side' || p.kind === 'tally').map((p) =>
      `<button data-place="${p.id}" class="place"><b>${esc(title(p))}</b><small>${esc(sub(p))}</small></button>`).join('');
    html += `<details class="yard-traders"><summary>Sides and the Tally</summary><div class="places">${sides}</div></details>`;
    html += '<p class="hint">Drag to turn · WASD to move · Zoom with wheel</p>';
    return html;
  }
  panelKey() { return ''; }
  ui() {}
}
