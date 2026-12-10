/**
 * Ashore at a captain's own cove: the camera, the scene and the building work.
 *
 * The ship lies safe at anchor in the hidden lagoon (the server has taken her
 * off the open sea). The captain looks around with the camera (pan, turn in
 * quarter turns, zoom) and builds by clicking: a new building is placed
 * anywhere it fits on the grid of src/sim/hideout.js, and any building can be
 * moved. The server checks every placement again.
 */
import { buildHideout, plate } from './hideout.js';
import { HCELL, HW, HH, MARGIN, LEVEL_Z, FOOT, footprint, coveFor } from '../sim/hideout.js';

/** How big her own ship is drawn ashore, against the terrain (1: as at sea). */
const SHIP_SIZE = 0.5;
import { BUILDINGS, BUILDING, nextLevel, effect } from '../sim/bases.js';
import { SQUASH, SPACING } from '../renderer.js';

const PAN = 170;                          // art px a second
const QUARTER = Math.PI / 2;

/** The art for a building at a level, if it has any there. Inside the cove the walls are a gatehouse. */
const artFor = (id, n) => (id === 'palisade' ? (n ? `cove_gate_${n}` : null) : id === 'slipway' && !n ? null : `cove_${id}_${n}`);

export class Inside {
  /**
   * opts: { renderer, tex, chart, makeView(loadout), send(cmd), toast(text), canvas }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.active = false;
    this.cove = null;                     // the cove's ground (src/sim/hideout.js)
    this.scene = null;                    // its terrain, built the first time
    this.seaChart = null;
    this.view = null;                     // the game's camera, while ashore
    this.turnTo = 0;
    this.keys = new Set();
    this.ghost = null;                    // { id, r, move } while placing a building
    this.selected = null;
    this.hover = null;                    // the pointer, in client px
    this.built = null;                    // building stacks, and the key they were made for
    this.builtKey = '';
    this.moored = null;
    this.mooredKey = '';
  }

  /** Go ashore: make (once) the inside of this cove, swap in its coast and look over the anchorage. base: { id, jx, jy, heading }. */
  enter(cam, base) {
    const cove = coveFor(this.chart, base);
    if (cove !== this.cove) { this.cove = cove; this.scene = buildHideout(this.renderer, cove); this.builtKey = ''; }
    this.seaChart = this.renderer.chart;
    this.renderer.chart = this.scene.chart;
    this.active = true;
    this.view = cam;
    this.turnTo = Math.round(cam.angle / QUARTER) * QUARTER;
    cam.x = this.cove.moor.x; cam.y = this.cove.moor.y - 30; cam.spin = 0;
    this.ghost = null; this.selected = null;
    this.keys.clear();
  }

  /** Back to sea. */
  leave(cam) {
    if (this.seaChart) this.renderer.chart = this.seaChart;
    this.active = false;
    this.ghost = null;
    cam.spin = 0;
  }

  /** A key went down: true if it was ours. */
  keyDown(e, actions) {
    const c = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(c)) { this.keys.add(c); return true; }
    if (e.repeat) return true;
    if (c === 'KeyQ') this.turnTo -= QUARTER;
    else if (c === 'KeyE') this.turnTo += QUARTER;
    else if (c === 'KeyR' && this.ghost) this.ghost.r = (this.ghost.r + 1) % 4;
    else if (c === 'Escape') { this.ghost = null; this.selected = null; }
    else if (c === 'KeyH') this.send({ c: 'exit' });
    else if (c === 'KeyY') actions.yard();
    else if (c === 'KeyM') actions.map();
    else if (c === 'KeyV') actions.water();
    else return false;
    return true;
  }
  keyUp(e) { this.keys.delete(e.code); }

  /** Pan the camera by a drag of (dx, dy) client px. */
  drag(dx, dy, cam) {
    const k = Math.min(window.devicePixelRatio || 1, 2) / this.renderer.scale;
    const u = -dx * k, v = -dy * k / SQUASH;
    cam.x += u * cam.cos - v * cam.sin;
    cam.y += u * cam.sin + v * cam.cos;
  }

  update(dt, cam) {
    const k = this.keys, right = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const down = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle);
    cam.x += (right * c - down * s) * PAN * dt;
    cam.y += (right * s + down * c) * PAN * dt;
    const m = MARGIN * HCELL;
    cam.x = Math.max(m, Math.min(HW - m, cam.x));
    cam.y = Math.max(m, Math.min(HH - m, cam.y));
    // turn in quarter turns, easing into each, so the terrain's tiles meet on whole pixels when it stops
    const d = this.turnTo - cam.angle;
    cam.angle = Math.abs(d) < 0.002 ? this.turnTo : cam.angle + d * (1 - Math.exp(-dt * 9));
  }

  /** The ground under a point on the canvas (client px): { x, y } in art px, or null. Looks from the highest terrace down. */
  pick(clientX, clientY, cam) {
    const r = this.canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2), R = this.renderer;
    const ax = (clientX - r.left) * dpr / R.scale, ay = (clientY - r.top) * dpr / R.scale;
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle);
    const at = (z) => {
      const u = ax - R.w / 2, v = (ay - R.h / 2 + z * SPACING) / SQUASH;
      return { x: cam.x + u * c - v * s, y: cam.y + u * s + v * c };
    };
    for (let l = LEVEL_Z.length - 1; l >= 1; l--) {
      if (l > 1 && LEVEL_Z[l] === LEVEL_Z[l - 1]) continue;
      const p = at(LEVEL_Z[l]);
      const here = this.cove.levelAtPx(p.x, p.y);
      if (l === 1 ? true : LEVEL_Z[here] === LEVEL_Z[l]) return p;
    }
    return null;
  }

  /** Where the ghost would stand with the pointer at p: { x, y, r } (top-left cell). */
  ghostPos(p) {
    const [w, d] = footprint(this.ghost.id, this.ghost.r);
    return { x: Math.round(p.x / HCELL - w / 2), y: Math.round(p.y / HCELL - d / 2), r: this.ghost.r };
  }

  /** Begin placing a building: a new one, or moving one that stands. */
  place(id, move = false) {
    this.ghost = { id, r: this.layout?.[id]?.r ?? 0, move };
    this.selected = id;
    this.toast(`Click where the ${BUILDING[id].levels[Math.max(1, this.lv?.[id] || 0)].name.toLowerCase()} should stand. R turns it, Esc puts it back`);
  }

  /** A click on the canvas (not a drag). */
  click(clientX, clientY, cam) {
    const p = this.pick(clientX, clientY, cam);
    if (!p) return;
    if (this.ghost) {
      const pos = this.ghostPos(p);
      const why = this.cove.canPlace(this.layout, this.ghost.id, pos);
      if (why) { this.toast(why); return; }
      this.send(this.ghost.move ? { c: 'move', b: this.ghost.id, ...pos } : { c: 'build', b: this.ghost.id, ...pos });
      this.ghost = null;
      return;
    }
    // pick a building to look at
    const cx = Math.floor(p.x / HCELL), cy = Math.floor(p.y / HCELL);
    let hit = null;
    for (const [id, pos] of Object.entries(this.layout || {})) {
      const [w, d] = footprint(id, pos.r);
      if (cx >= pos.x && cy >= pos.y && cx < pos.x + w && cy < pos.y + d) hit = id;
    }
    this.selected = hit;
  }

  /** Everything to draw ashore. base: the captain's own (profile.base); ship: our sim ship (her loadout and damage). */
  stacks(base, ship, t, dt, wind, batches) {
    this.layout = base?.layout || {};
    this.lv = base?.lv || {};
    const out = [...this.scene.tiles];
    // the buildings, rebuilt only when something changes
    const key = JSON.stringify([this.layout, this.lv, base?.build?.id]);
    if (key !== this.builtKey) {
      this.builtKey = key;
      this.built = [];
      for (const [id, pos] of Object.entries(this.layout)) {
        const at = this.cove.placedAt(id, pos), lift = id === 'slipway' ? 0 : Math.max(0, at.z - 1);
        const name = artFor(id, this.lv[id] || 0), tx = name && this.tex[name];
        if (tx) this.built.push({ tex: tx, x: at.x, y: at.y, heading: at.heading, lift, ao: 2, shallows: false, foamRing: 0, id });
        if (base.build?.id === id) this.built.push({ tex: this.tex.cove_scaffold, x: at.x, y: at.y, heading: at.heading, lift, ao: 0, shallows: false, foamRing: 0, id });
      }
    }
    for (const s of this.built) if (!(this.ghost?.move && this.ghost.id === s.id)) out.push(s);

    // the placing ghost and its outline, green where it fits
    if (this.ghost && this.hover) {
      const p = this.pick(this.hover.x, this.hover.y, this.view);
      if (p) {
        const pos = this.ghostPos(p), ok = !this.cove.canPlace(this.layout, this.ghost.id, pos), at = this.cove.placedAt(this.ghost.id, pos);
        const [w, d] = footprint(this.ghost.id, pos.r);
        const lift = this.ghost.id === 'slipway' ? 0 : Math.max(0, at.z - 1);
        out.push({ tex: plate(this.renderer, w, d, ok), x: at.x, y: at.y, heading: Math.PI / 2, lift: at.z + 0.5, ao: 0, shallows: false, foamRing: 0 });
        const name = artFor(this.ghost.id, Math.max(1, this.lv[this.ghost.id] || 0)), tx = name && this.tex[name];
        if (tx) out.push({ tex: tx, x: at.x, y: at.y, heading: at.heading, lift: lift + (ok ? 0 : 1), ao: 0, shallows: false, foamRing: 0 });
      }
    } else if (this.selected && this.layout[this.selected]) {
      const pos = this.layout[this.selected], at = this.cove.placedAt(this.selected, pos), [w, d] = footprint(this.selected, pos.r);
      out.push({ tex: plate(this.renderer, w, d, true), x: at.x, y: at.y, heading: Math.PI / 2, lift: at.z + 0.5, ao: 0, shallows: false, foamRing: 0 });
    }

    // her own ship at anchor in the lagoon, as she is fitted and as battered as she is
    const mk = JSON.stringify(ship.loadout || ship.cls) + this.cove.id;
    if (mk !== this.mooredKey) {
      this.mooredKey = mk;
      this.moored = this.makeView(ship.loadout || ship.cls);
      const M = this.cove.moor;
      Object.assign(this.moored.ship, { x: M.x, y: M.y, heading: M.heading, speed: 0, sail: 0, set: [0, 0] });
    }
    const m = this.moored.ship;
    for (const k of ['hull', 'masts', 'felled']) if (ship[k] !== undefined) m[k] = ship[k];
    for (const r of m.rigs) { const o = ship.rigs?.find((q) => q.name === r.name); if (o) { r.hp = o.hp; r.felled = o.felled; } }
    this.moored.animate(dt, t, wind);
    // drawn at half size, so she sits in the bay among hills and buildings at their scale
    const M = this.cove.moor;
    for (const s of this.moored.stacks) out.push({ ...s, x: M.x + (s.x - M.x) * SHIP_SIZE, y: M.y + (s.y - M.y) * SHIP_SIZE, lift: (s.lift || 0) * SHIP_SIZE, size: SHIP_SIZE });

    // white water where the stream comes down into the bay
    const fall = this.cove.fall;
    if (fall) {
      const [ex, ey] = fall[fall.length - 1], fx = (ex + 0.5) * HCELL, fy = (ey + 0.5) * HCELL;
      for (let i = 0; i < 5; i++) {
        const a = t * 1.7 + i * 1.3;
        const [sx, sy] = this.renderer.project(this.view, fx + Math.sin(a) * 4, fy + Math.cos(a * 0.7) * 2 + i * 1.2);
        batches.foam.add(sx, sy, 4 + i, (4 + i) * SQUASH, 0, 0.5 + 0.3 * Math.sin(a * 2), 0, 1);
      }
    }
    return out;
  }

  /** The panel ashore: stores, the works with each building to place, upgrade or move, and the way back to sea. */
  panel(profile, btn, bar, clock) {
    const b = profile.base, cargo = Math.round(profile.ship.cargo), room = Math.round(profile.ship.holdMax - profile.ship.cargo);
    let html = `<h2>Ashore at your cove</h2><p>${profile.gold.toLocaleString('en')} pieces of eight. Your ship lies safe in the lagoon.</p>`;
    html += `<div class="store"><span>Warehouse</span><span>${b.warehouse} / ${b.max}</span></div>${bar(b.warehouse, b.max)}`;
    html += `<div class="store"><span>Strongroom</span><span>${profile.vault} / ${profile.vaultMax}</span></div>${bar(profile.vault, profile.vaultMax, 'vault')}`;
    html += `<div class="store"><span>In your hold</span><span>${cargo} / ${profile.ship.holdMax}</span></div>`;
    html += '<div class="row">';
    html += btn('Stow cargo', { c: 'stow' }, '', !cargo || b.warehouse >= b.max);
    html += btn('Take aboard', { c: 'load' }, 'alt', !b.warehouse || room <= 0);
    html += btn('Lock away', { c: 'lock' }, '', !b.warehouse || profile.vault >= profile.vaultMax);
    html += btn('Bring up', { c: 'unlock' }, 'alt', !profile.vault || b.warehouse >= b.max);
    html += '</div>';
    for (const d of BUILDINGS) {
      const n = b.lv[d.id] || 0, next = nextLevel(b.lv, d.id), here = b.build?.id === d.id, placed = !!b.layout?.[d.id];
      html += `<div class="work${this.selected === d.id ? ' sel' : ''}" data-sel="${d.id}"><div class="store"><span>${d.name}</span><span>${d.levels[n].name}</span></div>`;
      html += `<p class="hint">Now ${effect(d.id, n)}${next ? `; next ${effect(d.id, next.n)}` : ''}</p>`;
      if (here) {
        html += `<div class="fill"><i style="width:${Math.round(100 * (1 - b.build.left / Math.max(1, b.build.total)))}%"></i></div><p class="hint">${next.name}: ${clock(b.build.left)} to go</p>`;
      } else if (next) {
        const busy = !!b.build || profile.gold < next.cost;
        const label = `${next.name} · ${next.cost.toLocaleString('en')} · ${next.mins} min`;
        html += placed || !FOOT[d.id] ? btn(label, { c: 'build', b: d.id }, 'alt', busy) : `<button data-place="${d.id}" class="alt"${busy ? ' disabled' : ''}>Choose a place: ${label}</button>`;
      } else html += '<p class="hint">Built as far as it goes.</p>';
      if (placed && !here) html += `<button data-move="${d.id}" class="ghost">Move it</button>`;
      html += '</div>';
    }
    html += btn(b.patch < 100 ? `Patch her up (hull to ${b.patch}%)` : 'Make her good on the slipway', { c: 'patch' }, '', b.patch < 100 && profile.ship.hull >= b.patch);
    html += '<button data-yard class="alt">Shipyard: class, guns, upgrades (Y)</button>';
    html += btn('Put to sea (H)', { c: 'exit' }, 'crown');
    html += '<p class="hint">WASD or drag to look around, Q / E to turn, wheel to zoom. Click a building to pick it out. Your people build on while you are at sea.</p>';
    return html;
  }

  /** What the panel needs redrawing for. */
  panelKey() { return `${this.selected}:${this.ghost?.id}`; }
}
