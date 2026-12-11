/**
 * The inventory's ship: her real model, the slices the game stacks at sea, drawn
 * big on moving water by src/client/shipstack.js. She can be turned by dragging.
 * Where something aboard can be fitted there is a mark, a "!": it opens out to
 * say what it is when the pointer is over it, and a click brings the camera in
 * on that part of her and puts up a card of what is fitted there and what
 * could be. One of the marks is the hold: there her side and deck are cut away,
 * the rigging thins out, and the cargo grid lies on the hold's floor with every
 * item standing on it as a crate.
 *
 * The ship is one WebGL canvas. The grid and the crates are DOM, on a plane
 * tipped and turned in CSS to lie exactly as the canvas's voxels do, and moved
 * with the same camera every frame; they are only there in the hold.
 *
 * Coordinates are the model's: units of half an art px from the hull's centre,
 * u across, v towards the bow, z up (see shipstack.js). The grid's cells are
 * squares of hold.c units, drawn CELL px across on their plane.
 *
 * This module only draws. The cells and crates carry the same data-* attributes
 * as the ledger's flat grids, and the cards are the ledger's own markup, so
 * src/client/inventory.js drags, drops and fits on them as it does elsewhere.
 */
import { CLASSES } from '../ships.js';
import { ITEMS, iconFor, footprint, entryId, isTurned, columns } from '../sim/inventory.js';
import { loadShip, fitHold, ShipGL, SQUASH, LIFT, FLOOR_Z, SUN } from './shipstack.js';

export const CELL = 64;
const COLS = columns('cargo');
const TAU = 2 * Math.PI, rad = (d) => d * Math.PI / 180;
// As first seen she lies bow up and to the left, a third of a turn round from nose-down:
// the camera sees her quarter, one whole side and the stern.
const YAW = rad(120);
// The game's camera in CSS: tip the plane back until its depth is squashed as the game's
// ground is, and stretch its height so that a px of translateZ lifts a px up the screen.
const PHI = Math.acos(SQUASH), KZ = LIFT / Math.sin(PHI);
const deg = (r) => (r * 180 / Math.PI).toFixed(3) + 'deg';
const TIP = `rotateX(${deg(PHI)}) scaleZ(${KZ.toFixed(4)})`, UNTIP = `scaleZ(${(1 / KZ).toFixed(4)}) rotateX(${deg(-PHI)})`;
// The parts of her a mark can stand on, and how she is turned to show each: her broadside for
// the guns, her stern for the crew's quarters, her bow for the chasers.
const PARTS = ['rig', 'battery', 'guns', 'crew', 'hull', 'hold'];
const TURNED = { battery: rad(118), guns: rad(-28), crew: rad(158), hull: rad(96), rig: rad(128), hold: YAW };
const GLIDE = 850;                        // ms the camera takes between views
const APART = 34;                         // px between two marks' centres, at the least

const HEIGHT = { cannon: 34, hull: 24, crew: 30, fruit: 26, repair: 22, jewels: 18 };
const BAND = { loot: '#d9a52a', consumable: '#6a8a3a', equipment: '#4f7f94', battery: '#4f7f94' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const px = (n) => `${Math.round(n * 10) / 10}px`;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Where a point of her lies on the screen, in units from the hull's centre, turned by yaw. */
function screen([u, v, z], yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  return [u * cs - v * sn, (u * sn + v * cs) * SQUASH - z * LIFT];
}

/** Fit a hold of `rows` rows into the ship, and work out where things are aboard her. */
function sceneFor(model, rows) {
  const hull = model.hull, m = hull.m, res = m.res || 1, H = m.hull || {}, k = hull.vs * res;      // units to the art px
  const hold = fitHold(hull, COLS, rows);
  const beam = (H.beam ?? hull.w / 4 / res) * k, bow = (H.bow ?? hull.h / 2 / res) * k, stern = (H.stern ?? -hull.h / 2 / res) * k;
  const rail = H.rail?.length ? H.rail : [[0, 0, 6]], top = (i) => rail[i][2] * k, mid = rail.length >> 1;
  const mast = model.rigs.filter((r) => r.m.kind !== 'flag').sort((a, b) => b.m.along - a.m.along)[0];
  const guns = H.guns?.length ? H.guns : [0];
  const gu = (hold.u0 - hull.w / 2) * hull.vs, gv = (hold.v0 - hull.h / 2) * hull.vs, c = hold.c * hull.vs;   // the grid's corner and cell, units
  const U = hold.nu * c, V = hold.nv * c;
  const anchors = {
    hull: [beam * 0.72, (gv + V + bow) / 2, 5],
    crew: [0, stern * 0.72, top(0) - 2],
    guns: [0, bow * 0.80, top(rail.length - 1)],
    rig: mast ? [0, mast.m.along * k, ((mast.m.zBase || 0) + mast.count * 0.45) * mast.vs] : [0, 0, 40],
    battery: [beam - 3, guns[guns.length >> 1] * k, top(mid) - 1],
    hold: [gu + U / 2, gv + V / 2, top(mid) - 3],
  };
  // the room she needs to turn in: how far anything of her reaches from the mast line, and how tall she stands
  let reach = 8, tall = 8;
  for (const [i, s] of [hull, ...model.rigs].entries()) {
    const off = i ? s.m.along * k : 0, zBase = i ? (s.m.zBase || 0) * s.vs : 0;
    s.rects.forEach((r, z) => {
      if (!r) return;
      const x0 = (r[2] - s.w / 2) * s.vs, y0 = (r[3] - s.h / 2) * s.vs + off, x1 = x0 + r[4] * s.vs, y1 = y0 + r[5] * s.vs;
      // a fore-and-aft rig swings on its mast, so its own length is its reach
      reach = Math.max(reach, Math.hypot(Math.max(-x0, x1), Math.max(-y0, y1)));
      tall = Math.max(tall, (z + 1) * s.vs + zBase);
    });
  }
  return { hold, anchors, gu, gv, c, U, V, rows, reach, tall, deck: top(mid) - 4 };
}

export class ShipView {
  constructor() {
    this.view = 'ship'; this.key = ''; this.size = [0, 0]; this.scenes = new Map(); this.cards = {};
    this.yaw = YAW; this.cam = null; this.drift = [0, 0]; this.last = 0;
    this.el = document.createElement('div'); this.el.className = 'vessel-stage ship-view loading';
    this.el.innerHTML = `<canvas class="vs-gl"></canvas>
      <div class="vs-planewrap"><div class="vs-plane"><div class="vs-hold"></div></div></div>
      <div class="vs-marks"></div>
      <aside class="vs-card" hidden></aside>
      <div class="vs-chips"><span class="vs-title"></span><span class="vs-views"><button data-action="view" data-view="ship">Whole ship</button><button data-action="view" data-view="hold">Into the hold</button></span></div>
      <div class="vs-hint"></div>`;
    const q = (c) => this.el.querySelector(c);
    this.canvas = q('.vs-gl'); this.plane = q('.vs-plane'); this.hold = q('.vs-hold'); this.marks = q('.vs-marks'); this.card = q('.vs-card');
    try { this.gl = new ShipGL(this.canvas); } catch (e) { console.error(e); this.el.classList.add('no-gl'); }
    this.el.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) < 4 || e.target.closest('.vs-card')) return;
      e.preventDefault();
      if (e.deltaY > 0) this.setView('ship'); else if (this.view === 'ship') this.setView('hold');
    }, { passive: false });
    // dragging the water or the ship turns her
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.vs-mark, .vs-card, .vs-chips, [data-item]')) return;
      this.turning = { id: e.pointerId, x: e.clientX, yaw: this.yaw, moved: false };
    });
    this.el.addEventListener('pointermove', (e) => {
      const t = this.turning;
      if (!t || t.id !== e.pointerId) return;
      if (!t.moved && Math.abs(e.clientX - t.x) < 5) return;
      if (!t.moved) {
        t.moved = true; this.el.setPointerCapture(e.pointerId); this.el.classList.add('turning');
        if (this.glide) { this.cam = this.glide.to; this.glide = null; }      // a turn cuts a glide short
        t.yaw = this.cam ? this.cam.yaw : this.yaw; t.x = e.clientX;
      }
      this.yaw = t.yaw - (e.clientX - t.x) * 0.009;
      this.run();
    });
    const done = (e) => {
      const t = this.turning;
      if (!t || t.id !== e.pointerId) return;
      this.turning = null; this.el.classList.remove('turning');
      if (t.moved) { this.swallow = true; setTimeout(() => { this.swallow = false; }, 0); }
    };
    this.el.addEventListener('pointerup', done); this.el.addEventListener('pointercancel', done);
    // the click that ends a turn is not a click on whatever lay under it
    this.el.addEventListener('click', (e) => { if (this.swallow) { e.stopPropagation(); e.preventDefault(); this.swallow = false; } }, true);
    new ResizeObserver(() => this.layout()).observe(this.el);
  }

  /** 'ship' for the whole of her, or the part to go in on: one of PARTS. */
  setView(v) {
    if (v !== 'ship' && !this.kinds?.includes(v)) v = 'ship';
    if (v === this.view) return;
    this.view = v;
    this.el.classList.toggle('ship-view', v === 'ship'); this.el.classList.toggle('hold-view', v === 'hold');
    this.el.classList.toggle('part-view', v !== 'ship' && v !== 'hold');
    this.showCard();
    this.aim();
  }

  /**
   * Redraw for the ship as she is: `ship` the player's ship (class, loadout, hold),
   * `cargo` the hold's layout, `cards` what can be fitted where, by part: { label, html }
   * (the ledger makes them, so they keep its drag and drop). opts: `selected` what's picked up,
   * `used` the cells filled, `home` whether she lies in harbour (sails furled, still water) or is at sea.
   */
  update(ship, cargo, cards, opts = {}) {
    this.args = [ship, cargo, cards, opts];
    const art = (CLASSES[ship.cls] || CLASSES.sloop).art, rows = Math.max(2, Math.ceil(ship.holdMax / COLS));
    const key = art + ',' + rows;
    const was = this.home;
    this.cargo = cargo; this.holdMax = ship.holdMax; this.used = opts.used ?? 0; this.home = !!opts.home; this.cards = cards;
    this.kinds = PARTS.filter((k) => cards[k]);
    if (this.view !== 'ship' && !cards[this.view]) this.setView('ship');
    if (key !== this.key) { this.key = key; this.show(art, rows, key); }
    this.chips();
    this.showCard();
    if (this.scene?.key !== key) { this.hold.innerHTML = ''; this.marks.innerHTML = ''; return; }     // her model is still coming
    this.marks.innerHTML = this.kinds.map((k) => `<button class="vs-mark" data-action="view" data-view="${k}" aria-label="${esc(cards[k].label)}"><i>!</i><span>${esc(cards[k].label)}${cards[k].note ? ` <em>${esc(cards[k].note)}</em>` : ''}</span></button>`).join('');
    this.hold.innerHTML = this.cells(rows, ship.holdMax, cargo, opts.selected) + (this.previewHtml || '');
    this.placed = '';
    if (was !== this.home && this.cam) this.aim(); else this.run();      // her sails are set at sea and furled at home
  }

  /** Bring the ship up: from those already fitted out, or by loading her slices. */
  show(art, rows, key) {
    const mount = (scene) => {
      this.scene = scene;
      const { gu, gv, c, hold } = scene, k = CELL / c;
      this.gl?.setShip(scene.model);
      Object.assign(this.hold.style, { left: px(gu * k), top: px(gv * k), width: hold.nu * CELL + 'px', height: hold.nv * CELL + 'px', transform: `translateZ(${px((FLOOR_Z + 1) * LIFT * k)})` });
      this.el.classList.remove('loading');
      this.cam = null;
      this.layout(true);
    };
    if (this.scenes.has(key)) return mount(this.scenes.get(key));
    this.el.classList.add('loading');
    loadShip(art).then((model) => {
      if (this.key !== key) return;
      const scene = { ...sceneFor(model, rows), model, key };
      this.scenes.set(key, scene);
      mount(scene);
      this.update(...this.args);
    }).catch((e) => console.error('The ship could not be drawn:', e));
  }

  /** The card of the part the camera is in on. */
  showCard() {
    const c = this.view !== 'ship' && this.cards[this.view];
    this.card.hidden = !c;
    const html = c ? `<header><div><small>${this.view === 'hold' ? 'BELOW DECKS' : 'FITTED HERE'}</small><h4>${esc(c.label)}</h4></div><button data-action="view" data-view="ship" aria-label="Back to the whole ship">×</button></header>${c.html}` : '';
    if (html !== this.cardHtml) { this.cardHtml = html; this.card.innerHTML = html; }
  }

  /** Where cell (col, row) lies on the hold's floor, for something fw cells wide and fh deep: [left, top, width, height] px.
   *  Cell 0 is the far corner by the bow as she first lies; columns come towards the camera, rows run aft. */
  rect(col, row, fw = 1, fh = 1) {
    const { nv, keelRows } = this.scene.hold;
    return keelRows ? [col * CELL, (nv - row - fh) * CELL, fw * CELL, fh * CELL] : [row * CELL, (nv - col - fw) * CELL, fh * CELL, fw * CELL];
  }

  /** The grid's cells (buttons the ledger drops on) and a crate for each item. */
  cells(rows, holdMax, cargo, selected) {
    const out = [], covered = new Set();
    cargo.forEach((e, i) => { if (!e) return; const [w, hgt] = footprint(e); for (let r = 0; r < hgt; r++) for (let c = 0; c < w; c++) covered.add(i + r * COLS + c); });
    for (let i = 0; i < rows * COLS; i++) {
      const [x, y] = this.rect(i % COLS, Math.floor(i / COLS)), pos = `left:${x}px;top:${y}px`;
      if (i >= holdMax) { out.push(`<div class="hold-cell closed" style="${pos}"></div>`); continue; }
      out.push(`<button class="hold-cell ${covered.has(i) ? 'covered' : ''}" data-target="cargo" data-source="cargo" data-index="${i}" aria-label="Hold cell ${i + 1}" style="${pos}"></button>`);
    }
    cargo.forEach((e, i) => {
      if (!e || !ITEMS[entryId(e)]) return;
      const sel = selected?.source === 'cargo' && selected.index === i;
      out.push(this.crate(e, i, { sel, attrs: `data-target="cargo" data-source="cargo" data-index="${i}" data-item="${entryId(e)}" data-turned="${isTurned(e) ? 1 : 0}"` }));
    });
    return out.join('');
  }

  /** A crate standing on cell i: its four sides (only those facing the camera are drawn), its top, and the item's picture on top. */
  crate(e, i, { sel = false, attrs = '', tint = '' } = {}) {
    const id = entryId(e), d = ITEMS[id], icon = iconFor(id), [w, hgt] = footprint(e);
    const [x, y, bx, by] = this.rect(i % COLS, Math.floor(i / COLS), w, hgt);
    const X = bx - 6, Y = by - 6, z = HEIGHT[icon] || 24;                 // across the beam, along the keel, up
    const S = Math.min(w, hgt) >= 2 ? 100 : Math.max(w, hgt) >= 2 ? 78 : 60;
    const tag = attrs ? 'button' : 'div';
    const label = attrs ? ` aria-label="${esc(d.name)} · ${w} × ${hgt} · hold cell ${i + 1}" title="${esc(d.name)}"` : '';
    return `<${tag} class="crate ${d.kind} ${sel ? 'selected' : ''} ${tint ? 'ghost ' + tint : ''}" ${attrs}${label} style="left:${x + 3}px;top:${y + 3}px;width:${X}px;height:${Y}px">`
      + `<i class="side xp" style="left:${X - z}px;width:${z}px;height:${Y}px"></i><i class="side xn" style="width:${z}px;height:${Y}px"></i>`
      + `<i class="side yp" style="top:${Y - z}px;width:${X}px;height:${z}px"></i><i class="side yn" style="width:${X}px;height:${z}px"></i>`
      + `<i class="lid" style="transform:translateZ(${z}px)"><b style="background:${BAND[d.kind] || BAND.loot}"></b></i>`
      + `<i class="pic" style="left:${px(X / 2 - S / 2)};top:${px(Y / 2 - S)};width:${S}px;height:${S}px;transform:translateZ(${z + 1}px) var(--upright)"><img src="assets/inventory/${icon}.png" alt=""></i>`
      + `</${tag}>`;
  }

  /** Show where a dragged item would go: `entry` at cell `index`, green if it fits. Null clears it. */
  preview(entry, index, ok) {
    const html = entry == null || index == null || !this.scene ? '' : this.crate(entry, index, { tint: ok ? 'fits' : 'blocked' });
    if (html === (this.previewHtml || '')) return;
    this.previewHtml = html;
    this.hold.querySelector('.crate.ghost')?.remove();
    if (html) this.hold.insertAdjacentHTML('beforeend', html);
  }

  layout(force = false) {
    if (!this.scene) return;
    const W = this.el.clientWidth, H = this.el.clientHeight;
    if (!W || !H || (!force && W === this.size[0] && H === this.size[1])) return;
    this.size = [W, H];
    this.aim(true);
  }

  /**
   * Where the camera should be for the view: the point of her it keeps still (`look`, units), where on the
   * stage that point sits (`at`, px), px to the unit, her yaw, and how far the hold is open, the rigging gone and her sails set.
   */
  shot() {
    const { anchors, gu, gv, U, V, c, reach, tall } = this.scene, [W, H] = this.size, v = this.view;
    if (v === 'hold') {
      // room for the grid whichever way she is turned, and the height of a cell above it for the crates and her side
      const r = Math.hypot(U, V) / 2, card = Math.min(250, W * 0.3);
      const s = Math.min((W - card - 40) / (2 * r), (H - 110) / (2 * r * SQUASH + c * 1.1), 1.7 * CELL / c);
      return { look: [gu + U / 2, gv + V / 2, FLOOR_Z + 1], at: [(W - card) / 2 + 6, H / 2 + c * 0.45 * s + 4], s, yaw: TURNED.hold, cut: 1, fade: 1, set: 0 };
    }
    if (v !== 'ship') {
      const card = Math.min(290, W * 0.36), s = Math.max(4.5, Math.min(9, (W - card) / 62, H / 44));
      return { look: anchors[v], at: [(W - card) / 2, H * (v === 'rig' ? 0.5 : 0.56)], s, yaw: TURNED[v], cut: 0, fade: 0, set: 0 };      // her sails come in, to show what is under them
    }
    // the whole of her, with room to turn: her masts stand over her middle, so she is as tall as they are and half her length below
    const s = Math.min((W - 40) / (2 * reach), (H - 64) / (tall + reach * SQUASH));
    return { look: [0, 0, 0], at: [W / 2, 46 + tall * s + (H - 64 - (tall + reach * SQUASH) * s) / 2], s, yaw: this.yaw, cut: 0, fade: 0, set: this.home ? 0 : 1 };
  }

  /** Send the camera to the view's shot: gliding, or at once. */
  aim(instant = false) {
    if (!this.scene || !this.size[0]) return;
    const to = this.shot();
    if (this.view !== 'ship') {      // turn her the short way round
      const d = ((to.yaw - this.yaw) % TAU + TAU + Math.PI) % TAU - Math.PI;
      to.yaw = this.yaw + d;
    }
    if (instant || !this.cam) { this.cam = to; this.glide = null; } else this.glide = { from: { ...this.cam, yaw: this.yaw }, to, t0: performance.now() };
    this.aimed = to;
    this.yaw = this.cam.yaw;
    this.chips();
    this.run();
  }

  chips() {
    const v = this.view, label = this.cards[v]?.label;
    this.el.querySelector('.vs-title').textContent = v === 'ship' ? 'YOUR SHIP · DRAG TO TURN HER · ! TO LOOK CLOSER' : v === 'hold' ? `THE HOLD · ${this.used ?? 0} / ${this.holdMax ?? 0} CELLS` : (label || '').toUpperCase();
    this.el.querySelector('.vs-hint').innerHTML = v === 'hold' ? '<span>DRAG A CRATE · MOVE</span><span>R OR RIGHT-CLICK · TURN</span><span>SCROLL OUT · WHOLE SHIP</span>' : v === 'ship' ? '' : '<span>DRAG · TURN HER</span><span>SCROLL OUT · WHOLE SHIP</span>';
    for (const b of this.el.querySelectorAll('.vs-views button')) b.classList.toggle('active', b.dataset.view === (v === 'hold' ? 'hold' : 'ship') && (v === 'ship' || v === 'hold'));
  }

  /** Keep drawing while the stage is on the page: the water never stops. */
  run() {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame((t) => this.frame(t));
  }

  frame(now) {
    this.running = false;
    if (!this.el.isConnected || !this.el.offsetParent || !this.scene || !this.cam) return;      // put away: stop until wanted again
    // with the camera still there is only the water to move, and that at half pace: the game is drawing too
    if (!this.glide && !this.turning && this.placed && now - this.last < 30) return this.run();
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.glide) {
      const { from, to, t0 } = this.glide, k = Math.min(1, (now - t0) / GLIDE), e = ease(k), mix = (a, b) => a + (b - a) * e;
      this.cam = {
        look: from.look.map((a, i) => mix(a, to.look[i])), at: from.at.map((a, i) => mix(a, to.at[i])),
        s: Math.exp(mix(Math.log(from.s), Math.log(to.s))), yaw: mix(from.yaw, to.yaw), cut: mix(from.cut, to.cut), fade: mix(from.fade, to.fade), set: mix(from.set, to.set),
      };
      this.yaw = this.cam.yaw;
      if (k >= 1) { this.cam = to; this.glide = null; }
    } else this.cam.yaw = this.yaw;
    const { look, at, s, yaw, cut, fade, set } = this.cam, [W, H] = this.size;
    const [lx, ly] = screen(look, yaw), x = at[0] - lx * s, y = at[1] - ly * s;      // where the hull's centre is on the stage
    // at sea she is under way: the water slides aft
    if (!this.home) { this.drift[0] += -Math.sin(yaw) * 7 * dt; this.drift[1] += Math.cos(yaw) * 7 * dt; }
    if (this.gl) {
      const dpr = Math.min(2, window.devicePixelRatio || 1), { gu, gv, U, V } = this.scene;
      this.gl.resize(Math.round(W * dpr), Math.round(H * dpr));
      this.gl.draw({ cam: [x * dpr, y * dpr, s * dpr], yaw, set, fade, cut, px: dpr, hold: [gu, gv, gu + U, gv + V], time: now / 1000, drift: this.drift, lively: this.home ? 0 : 1 });
    }
    this.place(x, y, s, yaw, cut);
    this.run();
  }

  /** Move the DOM with the camera: the hold's plane, and the marks. */
  place(x, y, s, yaw, cut) {
    const key = [x.toFixed(1), y.toFixed(1), s.toFixed(3), yaw.toFixed(4), cut > 0.6, this.view].join();
    if (key === this.placed) return;
    this.placed = key;
    const k = s * this.scene.c / CELL;
    this.plane.style.transform = `translate(${px(x)},${px(y)}) scale3d(${k.toFixed(4)},${k.toFixed(4)},${k.toFixed(4)}) ${TIP} rotateZ(${deg(yaw)})`;
    this.plane.style.setProperty('--upright', `rotateZ(${deg(-yaw)}) ${UNTIP}`);
    // a crate's sides are lit as she is: each by how squarely it faces the light
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [name, nx, ny] of [['xp', 1, 0], ['xn', -1, 0], ['yp', 0, 1], ['yn', 0, -1]]) {
      const d = (nx * cs - ny * sn) * SUN[0] + (nx * sn + ny * cs) * SUN[1];
      this.plane.style.setProperty('--lit-' + name, (0.78 + 0.26 * Math.max(0, Math.min(1, (d + 1) / 2))).toFixed(3));
    }
    this.el.classList.toggle('hold-open', cut > 0.6);
    const whole = this.view === 'ship';
    // each mark stands on its part of her; where she is small or end on, they shoulder apart rather than stack
    const marks = [...this.marks.children], at = marks.map((b) => { const [mx, my] = screen(this.scene.anchors[b.dataset.view], yaw); return [x + mx * s, y + my * s]; });
    for (let pass = 0; pass < 6; pass++) for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const dx = at[j][0] - at[i][0], dy = at[j][1] - at[i][1], d = Math.hypot(dx, dy);
      if (d >= APART) continue;
      const ux = d > 0.01 ? dx / d : Math.cos(i * 2.4), uy = d > 0.01 ? dy / d : Math.sin(i * 2.4), push = (APART - d) / 2;
      at[i][0] -= ux * push; at[i][1] -= uy * push; at[j][0] += ux * push; at[j][1] += uy * push;
    }
    marks.forEach((b, i) => {
      b.style.transform = `translate(${px(at[i][0])},${px(at[i][1])})`;
      b.classList.toggle('flip', at[i][0] > this.size[0] - 170);
      b.tabIndex = whole ? 0 : -1;
    });
  }
}
