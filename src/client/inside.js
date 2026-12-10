/**
 * Ashore at a captain's own cove: the camera, the scene and the building work.
 *
 * The ship lies safe at anchor in the hidden lagoon (the server has taken her
 * off the open sea). The captain looks around with the camera (pan, turn
 * freely as at sea, zoom) and builds from the build bar along the bottom of
 * the screen: pick a building, then click where it should stand, turned any
 * way (R one way and T the other: tap for a step, hold to turn smoothly; or
 * press and drag to face it). A building that stands can be picked out, upgraded, dragged somewhere
 * else and turned where it stands. Buildings are drawn with the fine art
 * (cove_hd_*, four voxels to an art pixel, as fine as her ship here), which
 * comes the first time a captain goes ashore.
 * The server checks every placement again.
 */
import { buildHideout, plate } from './hideout.js';
import { HCELL, HW, HH, MARGIN, LEVEL_Z, FOOT, coveFor, normPos, covers } from '../sim/hideout.js';
import { BUILDING, nextLevel, effect } from '../sim/bases.js';
import { SQUASH, SPACING } from '../renderer.js';
import manifest from '../../assets/manifest.js';

/** How big her own ship is drawn ashore, against the terrain (1: as at sea). */
const SHIP_SIZE = 0.5;
const PAN = 170;                          // art px a second
const TURN_STEP = 15;                     // degrees a tap of R turns a building
const TAP = 0.18;                         // s: R held longer than this turns it smoothly
const TURN_RATE = 150;                    // degrees a second, at full speed

/** The build bar's tabs, and what is built under each. */
const GROUPS = [
  { id: 'stores', name: 'Stores', builds: ['warehouse', 'strongroom'] },
  { id: 'defences', name: 'Defences', builds: ['battery', 'palisade'] },
  { id: 'shipwright', name: 'Shipwright', builds: ['slipway'] },
];

/** The art for a building at a level, if it has any there. Inside the cove the walls are a gatehouse. */
const artFor = (id, n) => (id === 'palisade' ? (n ? `cove_gate_${n}` : null) : id === 'slipway' && !n ? null : `cove_${id}_${n}`);

const money = (n) => n.toLocaleString('en');
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;

/** A picture of a building for its card: its slices stacked up as the game draws them, lit from above. */
function stackPicture(img, m) {
  const w = m.w, h = m.h, n = m.count, cols = m.cols || Math.max(1, Math.floor(img.width / w));
  const H = Math.ceil(h * SQUASH + n), c = document.createElement('canvas');
  const k = Math.max(1, Math.floor(Math.min(72 / w, 64 / H)));   // whole pixels, as big as the card holds
  c.width = w * k; c.height = H * k;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.scale(k, k);
  for (let z = 0; z < n; z++) {
    g.filter = `brightness(${(0.62 + 0.4 * z / Math.max(1, n - 1)).toFixed(2)})`;
    g.drawImage(img, (z % cols) * w, Math.floor(z / cols) * h, w, h, 0, H - h * SQUASH - z, w, h * SQUASH);
  }
  return c.toDataURL();
}

export class Inside {
  /**
   * opts: { renderer, tex, images, chart, makeView(loadout), send(cmd), toast(text), canvas }
   */
  constructor(opts) {
    Object.assign(this, opts);
    this.active = false;
    this.cove = null;                     // the cove's ground (src/sim/hideout.js)
    this.scene = null;                    // its terrain, built the first time
    this.groundKey = '';                  // the layout the terrain was levelled for
    this.seaChart = null;
    this.view = null;                     // the game's camera, while ashore
    this.keys = new Set();
    this.ghost = null;                    // { id, a, move, at } while placing a building (at: set while pressing to turn it)
    this.selected = null;
    this.hover = null;                    // the pointer, in client px
    this.built = null;                    // building stacks, and the key they were made for
    this.builtKey = '';
    this.moored = null;
    this.mooredKey = '';
    this.tab = GROUPS[0].id;
    this.pictures = new Map();
    this.profile = null;
    this.uiKey = '';
    // the build bar along the bottom, and the card of the building picked out
    this.bar = document.createElement('div');
    this.bar.id = 'build'; this.bar.className = 'panel'; this.bar.hidden = true;
    this.card = document.createElement('div');
    this.card.id = 'pick'; this.card.className = 'panel'; this.card.hidden = true;
    document.body.append(this.bar, this.card);
    this.bar.addEventListener('click', (e) => this.barClick(e));
    this.card.addEventListener('click', (e) => this.cardClick(e));
  }

  /** Go ashore: make (once) the inside of this cove, swap in its coast and look over the anchorage. base: { id, jx, jy, heading }. */
  enter(cam, base) {
    this.loadLazy?.()?.then(() => { this.builtKey = ''; });   // the fine buildings, drawn as soon as they come
    const cove = coveFor(this.chart, base);
    if (cove !== this.cove) {
      if (this.scene) for (const t of this.scene.tiles) this.renderer.dropTexture(t.tex);
      this.cove = cove; this.scene = buildHideout(this.renderer, cove, base.layout); this.builtKey = '';
      this.groundKey = JSON.stringify(base.layout || {});
    }
    this.seaChart = this.renderer.chart;
    this.renderer.chart = this.scene.chart;
    this.active = true;
    this.view = cam;
    cam.x = this.cove.moor.x; cam.y = this.cove.moor.y - 30; cam.spin = 0;
    this.ghost = null; this.selected = null;
    this.keys.clear();
    this.uiKey = '';
    this.bar.hidden = false;
  }

  /** Back to sea. */
  leave(cam) {
    if (this.seaChart) this.renderer.chart = this.seaChart;
    this.active = false;
    this.ghost = null;
    this.selected = null;
    this.bar.hidden = true; this.card.hidden = true;
    cam.spin = 0;
  }

  /** A key went down: true if it was ours. */
  keyDown(e, actions) {
    const c = e.code;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyQ', 'KeyE'].includes(c)) { this.keys.add(c); return true; }
    if (c === 'KeyR' || c === 'KeyT') {
      // R turns it one way and T the other (Shift swaps them): a tap turns a step; held, it turns smoothly. On a building picked out, it turns it where it stands
      if (e.repeat || this.turning) return true;
      if (!this.ghost && this.selected && this.layout?.[this.selected] && this.profile?.base?.build?.id !== this.selected) {
        const pos = normPos(this.selected, this.layout[this.selected]);
        this.ghost = { id: this.selected, a: pos.a, move: true, at: { x: pos.x, y: pos.y }, inPlace: true };
      }
      if (this.ghost) this.turning = { key: c, dir: (c === 'KeyT') !== e.shiftKey ? -1 : 1, t0: performance.now(), from: this.ghost.a };
      return true;
    }
    if (e.repeat) return true;
    if (c === 'Escape') { if (this.ghost) { this.ghost = null; this.turning = null; } else this.selected = null; }
    else if (c === 'KeyH') this.send({ c: 'exit' });
    else if (c === 'KeyY') actions.yard();
    else if (c === 'KeyM') actions.map();
    else if (/^Digit[1-9]$/.test(c) && GROUPS[+c.slice(5) - 1]) this.tab = GROUPS[+c.slice(5) - 1].id;
    else return false;
    return true;
  }
  keyUp(e) {
    this.keys.delete(e.code);
    if (!this.turning || e.code !== this.turning.key) return;
    const tr = this.turning, g = this.ghost;
    this.turning = null;
    if (!g) return;
    if ((performance.now() - tr.t0) / 1000 < TAP || Math.abs(g.a - tr.from) < 2) {
      // a tap: on to the next step that way
      g.a = tr.dir > 0 ? (Math.floor(tr.from / TURN_STEP + 1e-6) + 1) * TURN_STEP : (Math.ceil(tr.from / TURN_STEP - 1e-6) - 1) * TURN_STEP;
    }
    g.a = ((g.a % 360) + 360) % 360;
    if (g.inPlace) {
      // turned where it stands: set it down there, or carry it about until it fits
      if (!this.setDown({ ...g.at, a: Math.round(g.a) % 360 })) { g.at = null; g.inPlace = false; }
    }
  }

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
    // Q / E swing the camera round freely, as at sea (the on-screen buttons do too)
    const want = (k.has('KeyE') || this.held?.has('camRight') ? 1 : 0) - (k.has('KeyQ') || this.held?.has('camLeft') ? 1 : 0);
    cam.spin += (want * 1.5 - cam.spin) * (1 - Math.exp(-dt * 8));
    cam.angle += cam.spin * dt;
    // R held: the building turns smoothly, gathering speed
    const tr = this.turning;
    if (tr && this.ghost) {
      const held = (performance.now() - tr.t0) / 1000;
      if (held >= TAP) this.ghost.a += tr.dir * Math.min(TURN_RATE, TURN_RATE * (held - TAP) * 3 + 40) * dt;
    } else this.turning = null;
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

  /** Where the ghost would stand with the pointer at p: { x, y, a } (centre in cells, to the half cell; angle). */
  ghostPos(p) {
    const a = ((Math.round(this.ghost.a) % 360) + 360) % 360;
    if (this.ghost.at) return { x: this.ghost.at.x, y: this.ghost.at.y, a };
    return { x: Math.round(p.x / HCELL * 2) / 2, y: Math.round(p.y / HCELL * 2) / 2, a };
  }

  /** Begin placing a building: a new one, or moving one that stands. */
  place(id, move = false) {
    this.ghost = { id, a: normPos(id, this.layout?.[id])?.a ?? 0, move, at: null };
    this.selected = id;
    const what = BUILDING[id].levels[Math.max(1, this.lv?.[id] || 0)].name.toLowerCase();
    this.toast(`Click where the ${what} should stand. Press and drag to face it; R and T turn it either way (tap for ${TURN_STEP}°, hold to turn smoothly); Esc puts it back`);
  }

  /** Try to set the ghost down at pos. */
  setDown(pos) {
    const why = this.cove.canPlace(this.layout, this.ghost.id, pos);
    if (why) { this.toast(why); return false; }
    this.send(this.ghost.move ? { c: 'move', b: this.ghost.id, ...pos } : { c: 'build', b: this.ghost.id, ...pos });
    this.ghost = null; this.turning = null;
    return true;
  }

  /**
   * The pointer went down on the canvas. While placing, it pins the building
   * there and dragging turns it to face the way of the drag; true if so (then
   * the drag doesn't pan).
   */
  pressDown(clientX, clientY, cam) {
    const p = this.pick(clientX, clientY, cam);
    if (!p) return false;
    if (!this.ghost) {
      // the building picked out can be picked up and dragged somewhere else
      const id = this.selected, saved = id && this.layout?.[id];
      if (!saved || this.profile?.base?.build?.id === id) return false;
      const pos = normPos(id, saved);
      if (!covers(id, pos, p.x / HCELL, p.y / HCELL)) return false;
      this.ghost = { id, a: pos.a, move: true, at: { x: pos.x, y: pos.y }, carry: { dx: pos.x - p.x / HCELL, dy: pos.y - p.y / HCELL, from: { x: pos.x, y: pos.y } } };
      return true;
    }
    if (this.ghost.inPlace) return true;   // R is turning it where it stands
    const { x, y } = this.ghostPos(p);
    this.ghost.at = { x, y };
    this.ghost.press = { x: clientX, y: clientY };
    return true;
  }
  pressMove(clientX, clientY, cam, snap) {
    const g = this.ghost;
    if (!g?.at || g.inPlace) return;
    if (g.carry) {
      const p = this.pick(clientX, clientY, cam);
      if (p) g.at = { x: Math.round((p.x / HCELL + g.carry.dx) * 2) / 2, y: Math.round((p.y / HCELL + g.carry.dy) * 2) / 2 };
      return;
    }
    const dx = clientX - g.press.x, dy = clientY - g.press.y;
    if (Math.hypot(dx, dy) < 8) return;
    // the drag on screen as a way on the ground; the building faces it
    const c = Math.cos(cam.angle), s = Math.sin(cam.angle), v = dy / SQUASH;
    const wx = dx * c - v * s, wy = dx * s + v * c;
    let a = Math.atan2(wy, wx) * 180 / Math.PI - 90;
    if (snap) a = Math.round(a / TURN_STEP) * TURN_STEP;
    g.a = ((Math.round(a) % 360) + 360) % 360;
  }
  pressUp() {
    const g = this.ghost;
    if (!g?.at || g.inPlace) return;
    const pos = this.ghostPos(null);
    if (g.carry) {
      // dropped where it was (a click on it), or somewhere it doesn't fit: it goes back
      if (pos.x === g.carry.from.x && pos.y === g.carry.from.y) { this.ghost = null; return; }
      if (!this.setDown(pos)) this.ghost = null;
      return;
    }
    if (!this.setDown(pos)) g.at = null;   // it doesn't fit there: keep placing
  }
  /** The press was cancelled (the pointer was lost). */
  pressCancel() {
    if (this.ghost?.carry) this.ghost = null;
    else if (this.ghost && !this.ghost.inPlace) this.ghost.at = null;
  }

  /** A click on the canvas (not a drag): pick out the building under it, or nothing. */
  click(clientX, clientY, cam) {
    const p = this.pick(clientX, clientY, cam);
    if (!p) return;
    if (this.ghost) { this.setDown(this.ghostPos(p)); return; }
    let hit = null;
    for (const [id, pos] of Object.entries(this.layout || {})) if (covers(id, normPos(id, pos), p.x / HCELL, p.y / HCELL)) hit = id;
    this.selected = hit;
  }

  /** A building's art ashore: the fine one once it has come, else the one drawn at sea. */
  art(name) { return name ? this.tex[name.replace('cove_', 'cove_hd_')] || this.tex[name] : null; }

  /** Everything to draw ashore. base: the captain's own (profile.base); ship: our sim ship (her loadout and damage). */
  stacks(base, ship, t, dt, wind, batches) {
    this.layout = base?.layout || {};
    this.lv = base?.lv || {};
    // the trees come down and the ground is levelled where a building goes up (only the tiles that change are made again)
    const ground = JSON.stringify(this.layout);
    if (ground !== this.groundKey) { this.groundKey = ground; this.scene = buildHideout(this.renderer, this.cove, this.layout, this.scene); }
    const out = [...this.scene.tiles];
    // the buildings, rebuilt only when something changes
    const key = JSON.stringify([this.layout, this.lv, base?.build?.id]);
    if (key !== this.builtKey) {
      this.builtKey = key;
      this.built = [];
      for (const [id, saved] of Object.entries(this.layout)) {
        const pos = normPos(id, saved), at = this.cove.placedAt(id, pos), lift = id === 'slipway' ? 0 : Math.max(0, at.z - 1);
        const tx = this.art(artFor(id, this.lv[id] || 0));
        if (tx) this.built.push({ tex: tx, x: at.x, y: at.y, heading: at.heading, lift, ao: 2, shallows: false, foamRing: 0, id });
        if (base.build?.id === id) this.built.push({ tex: this.art('cove_scaffold'), x: at.x, y: at.y, heading: at.heading, lift, ao: 0, shallows: false, foamRing: 0, id });
      }
    }
    for (const s of this.built) if (!(this.ghost?.move && this.ghost.id === s.id)) out.push(s);

    // the placing ghost and its outline, gold where it fits and red where it doesn't
    const outline = (id, pos, ok) => {
      const at = this.cove.placedAt(id, pos), [w, d] = FOOT[id];
      out.push({ tex: plate(this.renderer, w, d, ok), x: at.x, y: at.y, heading: at.heading, lift: at.z + 0.5, ao: 0, shallows: false, foamRing: 0 });
      return at;
    };
    if (this.ghost && (this.hover || this.ghost.at)) {
      const p = this.ghost.at ? null : this.pick(this.hover.x, this.hover.y, this.view);
      if (p || this.ghost.at) {
        const id = this.ghost.id, pos = this.ghostPos(p), ok = !this.cove.canPlace(this.layout, id, pos);
        const at = outline(id, pos, ok);
        const lift = id === 'slipway' ? 0 : Math.max(0, at.z - 1);
        const tx = this.art(artFor(id, Math.max(1, this.lv[id] || 0)));
        if (tx) out.push({ tex: tx, x: at.x, y: at.y, heading: at.heading, lift: lift + (ok ? 0 : 1), ao: 0, shallows: false, foamRing: 0 });
      }
    } else if (this.selected && this.layout[this.selected]) {
      outline(this.selected, normPos(this.selected, this.layout[this.selected]), true);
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

  // -------------------------------------------------------------------------
  // The build bar and the card of the building picked out
  // -------------------------------------------------------------------------

  /** A building's picture for the bar, at the level it would be built to next (or as it stands). */
  picture(id, n) {
    const name = artFor(id, Math.max(1, n));
    if (!this.pictures.has(name)) {
      const img = this.images?.[name], m = manifest[name];
      this.pictures.set(name, img && m ? stackPicture(img, m) : '');
    }
    return this.pictures.get(name);
  }

  /** Where a building stands with this captain: what it is, what's next, and why it can't be done now. */
  state(id) {
    const p = this.profile, b = p.base, d = BUILDING[id];
    const n = b.lv[id] || 0, next = nextLevel(b.lv, id), here = b.build?.id === id, placed = !!b.layout?.[id];
    let why = '';
    if (here) why = 'Your people are at work on it';
    else if (!next) why = 'Built as far as it goes';
    else if (b.build) why = `Your people are busy with the ${BUILDING[b.build.id].name.toLowerCase()}`;
    else if (p.gold < next.cost) why = `Wants ${money(next.cost)} pieces of eight`;
    return { d, n, next, here, placed, why, built: n > 0 || !d.levels[0].none };
  }

  /** Draw the bar and the card again if anything on them has changed, and keep the work's clock running. */
  ui(profile) {
    this.profile = profile;
    const b = profile?.base;
    if (!this.active || !b) return;
    const key = JSON.stringify([this.tab, b.lv, Object.keys(b.layout || {}), b.build?.id, profile.gold, this.ghost?.id, this.selected]);
    if (key !== this.uiKey) {
      this.uiKey = key;
      this.bar.innerHTML = this.barHtml();
      this.card.hidden = !this.selected || !b.layout?.[this.selected];
      if (!this.card.hidden) this.card.innerHTML = this.cardHtml(this.selected);
    }
    if (b.build) {
      const done = Math.round(100 * (1 - b.build.left / Math.max(1, b.build.total)));
      for (const el of document.querySelectorAll('#build [data-left], #pick [data-left]')) el.textContent = clock(b.build.left);
      for (const el of document.querySelectorAll('#build .prog i, #pick .prog i')) el.style.width = `${done}%`;
    }
  }

  barHtml() {
    const b = this.profile.base;
    let html = '<div class="tabs">';
    for (const [i, g] of GROUPS.entries()) html += `<button data-tab="${g.id}" class="${g.id === this.tab ? 'on' : ''}" title="${g.name} (${i + 1})">${g.name}</button>`;
    html += '<span class="work">';
    if (b.build) {
      const d = BUILDING[b.build.id], to = d.levels[b.build.to]?.name || d.name;
      html += `At work: ${to} <b data-left>${clock(b.build.left)}</b><span class="prog"><i></i></span>`;
    } else html += 'Your people are ready for work';
    html += '</span></div>';
    if (this.ghost) {
      const name = BUILDING[this.ghost.id].levels[Math.max(1, this.lv?.[this.ghost.id] || 0)].name;
      html += `<div class="placing"><b>${this.ghost.move ? 'Moving' : 'Placing'}: ${name}</b> · click to set it down · press and drag to face it · R / T turn it either way: tap for ${TURN_STEP}°, hold to turn smoothly · Esc to cancel</div>`;
    }
    html += '<div class="cards">';
    for (const id of GROUPS.find((g) => g.id === this.tab).builds) {
      const st = this.state(id), { d, n, next } = st;
      const cls = [st.placed ? 'placed' : '', st.why && !st.placed ? 'off' : '', this.selected === id ? 'sel' : '', st.here ? 'busy' : ''].join(' ');
      const sub = st.built ? d.levels[n].name : 'Not built';
      const price = st.here ? `<span class="cost">At work · <b data-left>${clock(this.profile.base.build.left)}</b></span>`
        : next ? `<span class="cost"><i class="coin"></i>${money(next.cost)} · ${next.mins} min</span>` : '<span class="cost">Complete</span>';
      html += `<button class="bcard ${cls}" data-card="${id}"><span class="pic"><img alt="" src="${this.picture(id, next ? next.n : n)}"></span>`;
      html += `<b>${d.name}</b><span class="lvl">${sub}</span>${price}`;
      // the card that comes up over it
      html += '<span class="tip">';
      html += `<b>${d.name}</b>${next ? ` <span class="to">→ ${next.name}</span>` : ''}<span class="blurb">${d.blurb}</span>`;
      html += `<span class="eff">Now: ${st.built ? effect(id, n) : 'none'}</span>`;
      if (next) html += `<span class="eff">Next: ${effect(id, next.n)}</span><span class="eff">${money(next.cost)} pieces of eight · ${next.mins} min</span>`;
      const hint = st.why || (st.placed ? 'Click to pick it out, then upgrade, move or turn it' : 'Click, then click where it should stand');
      html += `<span class="why${st.why ? ' no' : ''}">${hint}</span>`;
      html += '</span></button>';
    }
    html += '</div>';
    return html;
  }

  cardHtml(id) {
    const st = this.state(id), { d, n, next } = st;
    let html = `<h2>${d.name}</h2><p class="lvl">${d.levels[n].name} · level ${n + (d.levels[0].none ? 0 : 1)} of ${d.levels.length - (d.levels[0].none ? 1 : 0)}</p>`;
    html += `<p class="hint">${d.blurb}</p><p>Now ${effect(id, n)}${next ? `; next ${effect(id, next.n)}` : ''}</p>`;
    if (st.here) html += `<div class="prog"><i></i></div><p class="hint">${next.name}: <b data-left>${clock(this.profile.base.build.left)}</b> to go</p>`;
    else if (next) html += `<button data-up${st.why ? ' disabled' : ''}>Upgrade: ${next.name} · ${money(next.cost)} · ${next.mins} min</button>${st.why ? `<p class="hint">${st.why}</p>` : ''}`;
    else html += '<p class="hint">Built as far as it goes.</p>';
    if (!st.here) html += '<button data-move class="alt">Move or turn it</button>';
    if (!st.here) html += '<p class="hint">Drag it on the ground to move it. Hold R or T to turn it where it stands, one way or the other, or tap for a step.</p>';
    return html;
  }

  barClick(e) {
    const tab = e.target.closest('[data-tab]');
    if (tab) { this.tab = tab.dataset.tab; return; }
    const card = e.target.closest('[data-card]');
    if (!card) return;
    const id = card.dataset.card, st = this.state(id);
    if (st.placed) {
      // pick it out and look at it
      this.selected = id; this.ghost = null;
      const at = this.cove.placedAt(id, normPos(id, this.layout[id]));
      this.view.x = at.x; this.view.y = at.y;
      return;
    }
    if (st.why) { this.toast(st.why); return; }
    this.place(id);
  }

  cardClick(e) {
    const id = this.selected;
    if (!id) return;
    if (e.target.closest('button[data-up]')) this.send({ c: 'build', b: id });
    else if (e.target.closest('button[data-move]')) this.place(id, true);
  }

  /** The right-hand panel ashore: the stores and the ship. The works are in the build bar. */
  panel(profile, btn, bar) {
    const b = profile.base, cargo = Math.round(profile.ship.cargo), room = Math.round(profile.ship.holdMax - profile.ship.cargo);
    let html = `<h2>Ashore at your cove</h2><p>${money(profile.gold)} pieces of eight. Your ship lies safe in the lagoon.</p>`;
    html += `<div class="store"><span>Warehouse</span><span>${b.warehouse} / ${b.max}</span></div>${bar(b.warehouse, b.max)}`;
    html += `<div class="store"><span>Strongroom</span><span>${profile.vault} / ${profile.vaultMax}</span></div>${bar(profile.vault, profile.vaultMax, 'vault')}`;
    html += `<div class="store"><span>In your hold</span><span>${cargo} / ${profile.ship.holdMax}</span></div>`;
    html += '<div class="row">';
    html += btn('Stow cargo', { c: 'stow' }, '', !cargo || b.warehouse >= b.max);
    html += btn('Take aboard', { c: 'load' }, 'alt', !b.warehouse || room <= 0);
    html += btn('Lock away', { c: 'lock' }, '', !b.warehouse || profile.vault >= profile.vaultMax);
    html += btn('Bring up', { c: 'unlock' }, 'alt', !profile.vault || b.warehouse >= b.max);
    html += '</div>';
    html += btn(b.patch < 100 ? `Patch her up (hull to ${b.patch}%)` : 'Make her good on the slipway', { c: 'patch' }, '', b.patch < 100 && profile.ship.hull >= b.patch);
    html += '<button data-yard class="alt">Shipyard: class, guns, upgrades (Y)</button>';
    html += btn('Put to sea (H)', { c: 'exit' }, 'crown');
    html += '<p class="hint">Build from the bar below. WASD or drag to look around, Q / E or a right-drag to turn, wheel to zoom. Your people build on while you are at sea.</p>';
    return html;
  }

  /** What the right-hand panel needs redrawing for. */
  panelKey() { return ''; }
}
