/**
 * The inventory's ship: her real model, the slices the game stacks at sea, drawn
 * big by src/client/shipstack.js in the game's own three-quarter view, with her
 * side and deck cut away over the hold. Zooming moves one camera between the
 * whole ship (fittings in brass sockets round the edge, a dashed line from each
 * to where it works aboard) and the hold, where the cargo grid lies on the floor
 * and every item stands on it as a crate with its picture on top.
 *
 * Three layers, one over another: the hull with her hold open (a canvas); the
 * grid and the crates (DOM, on a plane tipped and turned in CSS to lie exactly
 * as the canvas's voxels do); masts, sails and rigging (a canvas), which fades
 * away when the camera goes down into the hold.
 *
 * Coordinates are the model's: voxels from the hull's centre, u across, v
 * towards the bow, z up (see shipstack.js). The grid's cells are squares of
 * hold.c voxels, drawn CELL px across, so the plane is CELL / hold.c px to the voxel.
 *
 * This module only draws. The cells and crates carry the same data-* attributes
 * as the ledger's flat grids, so src/client/inventory.js drags and drops on them as before.
 */
import { CLASSES } from '../ships.js';
import { ITEMS, iconFor, footprint, entryId, isTurned, columns } from '../sim/inventory.js';
import { loadShip, fitHold, drawShip, SQUASH, LIFT, FLOOR_Z } from './shipstack.js';

export const CELL = 64;
const COLS = columns('cargo');
// She lies bow up and to the left, a third of a turn round from nose-down: the camera
// sees her quarter, one whole side and the stern.
const YAW = 2 * Math.PI / 3, CS = Math.cos(YAW), SN = Math.sin(YAW);
// The same camera in CSS: tip the plane back until its depth is squashed as the game's
// ground is, and stretch its height so that a px of translateZ lifts a px up the screen.
const deg = (r) => (r * 180 / Math.PI).toFixed(3) + 'deg';
const PHI = Math.acos(SQUASH), KZ = LIFT / Math.sin(PHI);
const PLANE = `rotateX(${deg(PHI)}) scaleZ(${KZ.toFixed(4)}) rotateZ(${deg(YAW)})`;
const UPRIGHT = `rotateZ(${deg(-YAW)}) scaleZ(${(1 / KZ).toFixed(4)}) rotateX(${deg(-PHI)})`;   // undoes it: faces the camera
const SLOT_ORDER = ['hull', 'crew', 'guns', 'rig', 'battery', 'hold'];
const KEEP = 4;                           // how many drawn ships to keep

const HEIGHT = { cannon: 34, hull: 24, crew: 30, fruit: 26, repair: 22, jewels: 18 };
const BAND = { loot: '#d9a52a', consumable: '#6a8a3a', equipment: '#4f7f94', battery: '#4f7f94' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const px = (n) => `${Math.round(n * 10) / 10}px`;

/** Where a voxel lies on the screen, in voxels from the hull's centre. */
const screen = ([u, v, z]) => [u * CS - v * SN, (u * SN + v * CS) * SQUASH - z * LIFT];

/** Draw a ship with a hold of `rows` rows, and work out where things are aboard her. */
function sceneFor(model, rows, set) {
  const hull = model.hull, m = hull.m, res = m.res || 1, H = m.hull || {};
  const hold = fitHold(hull, COLS, rows);
  const pic = drawShip(model, { yaw: YAW, set, hold });
  const beam = (H.beam ?? hull.w / 4 / res) * res, bow = (H.bow ?? hull.h / 2 / res) * res, stern = (H.stern ?? -hull.h / 2 / res) * res;
  const rail = H.rail?.length ? H.rail : [[0, 0, 6]], top = (i) => rail[i][2] * res;
  const mast = model.rigs.filter((r) => r.m.kind !== 'flag').sort((a, b) => b.m.along - a.m.along)[0];
  const guns = H.guns?.length ? H.guns : [0];
  const gu = hold.u0 - hull.w / 2, gv = hold.v0 - hull.h / 2;      // the grid's corner, from the hull's centre
  const anchors = {
    hull: [beam * 0.6, (gv + hold.nv * hold.c + bow) / 2, 6],            // her side, forward of the cut
    crew: [0, stern * 0.72, top(0) - 2],
    guns: [0, bow * 0.82, top(rail.length - 1) - 1],
    rig: mast ? [0, mast.m.along * res, (mast.m.zBase || 0) + mast.count * 0.5] : [0, 0, 40],
    battery: [3 - beam, guns[0] * res, top(rail.length >> 1) - 2],          // a gun on the far side, which the cut leaves standing
    hold: [gu + hold.nu * hold.c, gv + hold.nv * hold.c * 0.3, FLOOR_Z + 1],
  };
  return { hull, hold, pic, anchors, gu, gv, rows, S: CELL / hold.c };
}

export class ShipView {
  constructor() {
    this.view = 'ship'; this.key = ''; this.size = [0, 0]; this.scenes = new Map();
    this.el = document.createElement('div'); this.el.className = 'vessel-stage ship-view loading';
    this.el.innerHTML = `<div class="vs-camera"><div class="vs-origin"><div class="vs-layer vs-under"></div><div class="vs-plane"><div class="vs-hold"></div></div><div class="vs-layer vs-over"></div></div></div>
      <svg class="vs-leaders" aria-hidden="true"><path></path><g></g></svg>
      <div class="vs-sockets"></div>
      <div class="vs-chips"><span class="vs-title"></span><span class="vs-views"><button data-action="view" data-view="ship">Whole ship</button><button data-action="view" data-view="hold">Into the hold</button></span></div>
      <div class="vs-hint"><span>DRAG · MOVE</span><span>R OR RIGHT-CLICK · TURN</span><span>SCROLL OUT · WHOLE SHIP</span></div>`;
    const q = (c) => this.el.querySelector(c);
    this.camera = q('.vs-camera'); this.plane = q('.vs-plane'); this.hold = q('.vs-hold');
    this.under = q('.vs-under'); this.over = q('.vs-over');
    this.sockets = q('.vs-sockets'); this.leaders = q('.vs-leaders');
    this.plane.style.transform = PLANE;
    this.el.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) < 4) return;
      e.preventDefault();
      this.setView(e.deltaY < 0 ? 'hold' : 'ship');
    }, { passive: false });
    new ResizeObserver(() => this.layout()).observe(this.el);
  }

  setView(v) {
    if (v === this.view) return;
    this.view = v;
    this.el.classList.toggle('ship-view', v === 'ship'); this.el.classList.toggle('hold-view', v === 'hold');
    this.aim();
  }

  /**
   * Redraw for the ship as she is: `ship` the player's ship (class, loadout, hold),
   * `cargo` the hold's layout, `sockets` the fittings' markup by slot kind (the ledger
   * makes them, so they keep its drag and drop). opts: `selected` what's picked up,
   * `used` the cells filled, `home` whether she lies in harbour (sails furled) or is at sea.
   */
  update(ship, cargo, sockets, opts = {}) {
    this.args = [ship, cargo, sockets, opts];
    const art = (CLASSES[ship.cls] || CLASSES.sloop).art, rows = Math.max(2, Math.ceil(ship.holdMax / COLS));
    const key = [art, rows, opts.home ? 'furled' : 'set'].join();
    this.cargo = cargo; this.holdMax = ship.holdMax; this.used = opts.used ?? 0;
    this.sockets.innerHTML = SLOT_ORDER.filter((k) => sockets[k]).map((k) => `<div class="vs-socket" data-kind="${k}">${sockets[k]}</div>`).join('');
    if (key !== this.key) { this.key = key; this.show(art, rows, !opts.home, key); }
    this.chips();
    if (this.scene?.key !== key) { this.hold.innerHTML = ''; return; }     // her picture is still being drawn
    this.hold.innerHTML = this.cells(rows, ship.holdMax, cargo, opts.selected) + (this.previewHtml || '');
    this.placeSockets();
  }

  /** Bring the ship's picture up: from those already drawn, or by loading her slices and stacking them. */
  show(art, rows, set, key) {
    const mount = (scene) => {
      this.scene = scene;
      const { pic, hull, hold, S } = scene;
      for (const [slot, c] of [[this.under, pic.under], [this.over, pic.over]]) {
        Object.assign(c.style, { left: px(pic.x0 * S), top: px(pic.y0 * S), width: px(pic.wv * S), height: px(pic.hv * S) });
        slot.replaceChildren(c);
      }
      Object.assign(this.plane.style, { left: px(-hull.w * S / 2), top: px(-hull.h * S / 2), width: px(hull.w * S), height: px(hull.h * S) });
      Object.assign(this.hold.style, { left: px(hold.u0 * S), top: px(hold.v0 * S), width: hold.nu * CELL + 'px', height: hold.nv * CELL + 'px', transform: `translateZ(${px((FLOOR_Z + 1) * LIFT * S)})` });
      this.el.classList.remove('loading');
      this.layout(true);
    };
    if (this.scenes.has(key)) return mount(this.scenes.get(key));
    this.el.classList.add('loading');
    loadShip(art).then((model) => {
      if (this.key !== key) return;
      const scene = { ...sceneFor(model, rows, set), key };
      this.scenes.set(key, scene);
      if (this.scenes.size > KEEP) this.scenes.delete(this.scenes.keys().next().value);
      mount(scene);
      this.update(...this.args);
    }).catch((e) => console.error('The ship could not be drawn:', e));
  }

  /** Where cell (col, row) lies on the hold's floor, for something fw cells wide and fh deep: [left, top, width, height] px.
   *  Cell 0 is the far corner by the bow; columns come towards the camera, rows run aft. */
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

  /** A crate standing on cell i: the two sides the camera sees, its top, and the item's picture on top. */
  crate(e, i, { sel = false, attrs = '', tint = '' } = {}) {
    const id = entryId(e), d = ITEMS[id], icon = iconFor(id), [w, hgt] = footprint(e);
    const [x, y, bx, by] = this.rect(i % COLS, Math.floor(i / COLS), w, hgt);
    const X = bx - 6, Y = by - 6, z = HEIGHT[icon] || 24;                 // across the beam, along the keel, up
    const S = Math.min(w, hgt) >= 2 ? 100 : Math.max(w, hgt) >= 2 ? 78 : 60;
    const tag = attrs ? 'button' : 'div';
    const label = attrs ? ` aria-label="${esc(d.name)} · ${w} × ${hgt} · hold cell ${i + 1}" title="${esc(d.name)}"` : '';
    return `<${tag} class="crate ${d.kind} ${sel ? 'selected' : ''} ${tint ? 'ghost ' + tint : ''}" ${attrs}${label} style="left:${x + 3}px;top:${y + 3}px;width:${X}px;height:${Y}px">`
      + `<i class="near" style="left:${X}px;width:${z}px;height:${Y}px"></i>`
      + `<i class="aft" style="top:-${z}px;width:${X}px;height:${z}px"></i>`
      + `<i class="lid" style="transform:translateZ(${z}px)"><b style="background:${BAND[d.kind] || BAND.loot}"></b></i>`
      + `<i class="pic" style="left:${px(X / 2 - S / 2)};top:${px(Y / 2 - S)};width:${S}px;height:${S}px;transform:translateZ(${z + 1}px) ${UPRIGHT}"><img src="assets/inventory/${icon}.png" alt=""></i>`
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

  /** Where a voxel lands on the stage under camera `cam`. */
  project(p, cam) {
    const [x, y] = screen(p), [W, H] = this.size, k = cam.s * this.scene.S;
    return [W / 2 + cam.tx + k * x, H / 2 + cam.ty + k * y];
  }

  /** The camera that fits voxels into a rectangle of the stage. */
  fit(points, [rx0, ry0, rx1, ry1]) {
    const P = points.map(screen), S = this.scene.S, [W, H] = this.size;
    const xs = P.map((p) => p[0] * S), ys = P.map((p) => p[1] * S);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    const s = Math.min((rx1 - rx0) / (bx1 - bx0), (ry1 - ry0) / (by1 - by0), 1.6);
    return { s, tx: (rx0 + rx1) / 2 - W / 2 - s * (bx0 + bx1) / 2, ty: (ry0 + ry1) / 2 - H / 2 - s * (by0 + by1) / 2 };
  }

  layout(force = false) {
    if (!this.scene) return;
    const W = this.el.clientWidth, H = this.el.clientHeight;
    if (!W || !H || (!force && W === this.size[0] && H === this.size[1])) return;
    this.size = [W, H];
    const { pic, hold, gu, gv } = this.scene, side = Math.min(150, W * 0.18);
    // the picture's own corners are screen voxels already: put them back through as points on the water
    const flat = (X, Y) => [X * CS + (Y / SQUASH) * SN, -X * SN + (Y / SQUASH) * CS, 0];
    const u1 = gu + hold.nu * hold.c, v1 = gv + hold.nv * hold.c, f = FLOOR_Z + 1, t = f + hold.c;
    this.cams = {
      ship: this.fit([flat(pic.x0 + 4, pic.y0 + 2), flat(pic.x0 + pic.wv - 4, pic.y0 + pic.hv - 6)], [side, 40, W - side, H - 12]),
      hold: this.fit([[gu, gv, f], [u1, gv, f], [u1, v1, f], [gu, v1, f], [gu, gv, t], [gu, v1, t], [u1, v1, t]], [28, 52, W - 28, H - 48]),
    };
    this.aim(true);
    this.placeSockets();
  }

  aim(instant = false) {
    if (!this.cams) return;
    const c = this.cams[this.view];
    if (instant) this.camera.style.transition = 'none';
    this.camera.style.transform = `translate(${px(c.tx)},${px(c.ty)}) scale(${c.s.toFixed(4)})`;
    if (instant) { void this.camera.offsetWidth; this.camera.style.transition = ''; }
    this.chips();
  }

  chips() {
    this.el.querySelector('.vs-title').textContent = this.view === 'ship' ? 'I · THE WHOLE SHIP · SCROLL IN OR CLICK THE HOLD' : `II · THE HOLD · ${this.used ?? 0} / ${this.holdMax ?? 0} CELLS`;
    for (const b of this.el.querySelectorAll('.vs-views button')) b.classList.toggle('active', b.dataset.view === this.view);
  }

  /** Put the fittings round the edge, left and right, and draw a line from each to where it works. */
  placeSockets() {
    if (!this.cams || !this.scene) return;
    const [W, H] = this.size, cam = this.cams.ship;
    // each socket goes to the side its place aboard is nearer, in the order those places lie down
    // the stage, so no two lines cross
    const groups = [...this.sockets.children].map((g) => ({ g, at: this.project(this.scene.anchors[g.dataset.kind], cam) }))
      .sort((a, b) => a.at[0] - b.at[0]);
    const half = Math.ceil(groups.length / 2), byY = (a, b) => a.at[1] - b.at[1];
    const left = groups.slice(0, half).sort(byY), right = groups.slice(half).sort(byY);
    const paths = [], dots = [];
    for (const [col, list] of [['left', left], ['right', right]]) {
      const gap = (H - 40) / Math.max(1, list.length);
      list.forEach(({ g, at: [ax, ay] }, i) => {
        const gw = g.offsetWidth, gh = g.offsetHeight, top = 40 + gap * i + Math.max(0, (gap - gh) / 2);
        const x = col === 'left' ? 12 : W - 12 - gw;
        g.style.left = x + 'px'; g.style.top = Math.round(top) + 'px';
        g.classList.toggle('right', col === 'right');
        const sx = col === 'left' ? x + gw : x, sy = top + gh / 2 + 6;
        paths.push(`M${sx.toFixed(1)} ${sy.toFixed(1)} L${ax.toFixed(1)} ${ay.toFixed(1)}`);
        dots.push(`<circle cx="${ax.toFixed(1)}" cy="${ay.toFixed(1)}" r="4"></circle>`);
      });
    }
    this.leaders.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.leaders.querySelector('path').setAttribute('d', paths.join(' '));
    this.leaders.querySelector('g').innerHTML = dots.join('');
  }
}
