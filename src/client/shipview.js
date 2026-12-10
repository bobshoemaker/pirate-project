/**
 * The inventory's ship: one 3D scene in CSS, the whole vessel in three-quarter
 * view, its deck cut away over the hold. Zooming moves one camera between the
 * whole ship (fittings in brass sockets round the edge, a dashed line from each
 * to where it works aboard) and the hold, where the cargo grid lies on the floor
 * and every item stands on it as a crate with its picture on top.
 *
 * The hull is built the way the game builds its ships, as a stack of flat slices
 * (sprite stacking): each slice a div clipped to the hull's outline at its
 * height, lifted by translateZ. Slices above the hold floor have the hold cut out
 * of them, so the far side and the bow end stand as walls and the near side is open.
 *
 * Coordinates on the plane: x runs aft to fore along the keel, y across the beam
 * (the far side is small y), z up. The grid's columns run across the beam and its
 * rows along the keel, so the hold is as long as the ship's cargo needs.
 *
 * This module only draws. The cells and crates carry the same data-* attributes
 * as the ledger's flat grids, so src/client/inventory.js drags and drops on them as before.
 */
import { CLASSES } from '../ships.js';
import { ITEMS, iconFor, footprint, entryId, isTurned, columns } from '../sim/inventory.js';

export const CELL = 64;
const COLS = columns('cargo');            // across the beam
const CY = 200, PH = 2 * CY;              // the plane's centre line and its depth
const DZ = 84, QZ = 112, FZ = 100;        // main deck, quarterdeck, forecastle
const FLOOR_Z = 12;
const STERN = 210, QX = 170, BOW = 340;   // the solid stern, its raised deck, the bow beyond the hold
const GRID_X = 300;                       // where the grid starts: clear of what the stern hides
const GRID_Y = CY - COLS * CELL / 2;
const COS = Math.SQRT1_2, ISO_Y = 0.5 * Math.SQRT1_2, LIFT = Math.sqrt(3) / 2;

/** How many masts each kind of ship carries, and where they may stand. */
const MASTS = { piragua: 1, sloop: 1, dhow: 1, schooner: 2, brigantine: 2, brig: 2, xebec: 3, fluyt: 3, junk: 3, frigate: 3, galleon: 3, trader: 3 };
const SLOT_ORDER = ['hull', 'crew', 'guns', 'rig', 'battery', 'hold'];

const HEIGHT = { cannon: 34, hull: 24, crew: 30, fruit: 26, repair: 22, jewels: 18 };
const BAND = { loot: '#d9a52a', consumable: '#6a8a3a', equipment: '#4f7f94', battery: '#4f7f94' };
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const px = (n) => `${Math.round(n * 10) / 10}px`;
const poly = (pts) => 'polygon(' + pts.map(([x, y]) => `${px(x)} ${px(y)}`).join(',') + ')';

/** The hull's measurements for a hold of `rows` rows. */
function hullFor(rows) {
  const x0 = STERN, gx1 = GRID_X + rows * CELL, x1 = gx1 + 8, PW = x1 + BOW, FX = x1 + 150;
  const shape = (x) => x < x1 ? 0.82 + 0.18 * Math.sin(Math.PI / 2 * Math.min(1, x / (STERN + 80)))
    : Math.pow(Math.max(0, Math.cos(Math.PI / 2 * (x - x1) / BOW)), 0.6);
  const beam = (x, z) => (172 + 18 * Math.min(z, DZ) / DZ) * shape(x);
  return { rows, x0, x1, gx1, PW, FX, beam, cut: { x0, x1, y0: GRID_Y - 4 } };
}

/** One slice of the hull at height z, optionally with the hold cut out, between lo and hi along the keel. */
function outline(h, z, inset, cut, lo = 0, hi = h.PW) {
  const a = Math.max(lo, inset), e = Math.min(hi, h.PW - inset), xs = [a];
  for (let x = 26; x < e; x += 26) if (x > a) xs.push(x);
  xs.push(e);
  const b = (x) => Math.max(0, h.beam(x, z) - inset);
  const pts = xs.map((x) => [x, CY - b(x)]), back = xs.slice().reverse();
  const x0 = h.cut.x0 - inset, x1 = h.cut.x1 + inset, y0 = h.cut.y0 - inset;
  if (!cut) back.forEach((x) => pts.push([x, CY + b(x)]));
  else {
    back.filter((x) => x > x1).forEach((x) => pts.push([x, CY + b(x)]));
    pts.push([x1, CY + b(x1)], [x1, y0], [x0, y0], [x0, CY + b(x0)]);
    back.filter((x) => x < x0).forEach((x) => pts.push([x, CY + b(x)]));
  }
  return poly(pts);
}

function hullColour(z, top) {
  if (z === top) return '#3b2414';
  if (z < FLOOR_Z) return z < 8 ? '#24160c' : '#3a2416';
  if (z < 36) return '#5e3c1e';
  if (z < 52) return '#6b4423';
  if (z < 60) return '#d9b45a';
  return z < top - 8 ? '#8a5a32' : '#4a2f1a';
}

/** A picture standing upright on the plane at (x, y, z), turned to face the camera. */
const billboard = (x, y, z, S) => `left:${px(x - S / 2)};top:${px(y - S)};width:${S}px;height:${S}px;transform:translateZ(${z}px) rotateZ(45deg) rotateX(-60deg)`;
/** A strip standing up from the plane along the keel (an x-z plane), from height z, h tall. */
const standing = (x, w, z, hgt) => `left:${px(x)};top:${px(CY - hgt)};width:${px(w)};height:${px(hgt)};transform:translateZ(${z}px) rotateX(-90deg)`;

/** Where the masts stand and what they carry. */
function rigFor(cls, h) {
  const C = CLASSES[cls] || CLASSES.sloop, n = MASTS[C.art] || 1, rig = C.rig || 'square';
  const fore = h.x1 + (n === 3 ? 90 : 110), spots = n === 1 ? [h.x1 + 90] : n === 2 ? [90, fore] : [80, fore, h.x1 + 230];
  return spots.map((x, i) => {
    const z = x < h.x0 ? QZ : x >= h.FX ? FZ : DZ;
    const square = rig === 'square' || (rig === 'mixed' && x > h.x1);
    return { x, z, h: 250 - (i === 2 ? 30 : 0), square };
  });
}

/** Build the static scene for a ship: hull, decks, walls and rigging. Returns markup and the anchor points. */
function sceneFor(cls, rows) {
  const h = hullFor(rows), masts = rigFor(cls, h), out = [];
  out.push(`<div class="vs-sea"></div>`);
  out.push(`<div class="vs-fill vs-shadow" style="clip-path:${outline(h, 0, -16, false)};transform:translateZ(-1px)"></div>`);
  for (let z = 0; z <= DZ; z += 4) out.push(`<div class="vs-fill" style="clip-path:${outline(h, z, 0, z >= FLOOR_Z)};background:${hullColour(z, DZ)};transform:translateZ(${z}px)"></div>`);
  for (let z = DZ + 4; z <= QZ; z += 4) out.push(`<div class="vs-fill" style="clip-path:${outline(h, z, 0, false, 0, QX)};background:${z < QZ - 8 ? '#8a5a32' : hullColour(z, QZ)};transform:translateZ(${z}px)"></div>`);
  for (let z = DZ + 4; z <= FZ; z += 4) out.push(`<div class="vs-fill" style="clip-path:${outline(h, z, 0, false, h.FX, h.PW)};background:${z < FZ - 8 ? '#8a5a32' : hullColour(z, FZ)};transform:translateZ(${z}px)"></div>`);
  // the hold's floor, as far as the hull goes on the open side
  const fl = [[h.cut.x0, h.cut.y0], [h.cut.x1, h.cut.y0], [h.cut.x1, CY + h.beam(h.cut.x1, 11)]];
  for (let x = Math.floor(h.cut.x1 / 26) * 26; x > h.cut.x0; x -= 26) fl.push([x, CY + h.beam(x, 11)]);
  fl.push([h.cut.x0, CY + h.beam(h.cut.x0, 11)]);
  out.push(`<div class="vs-fill vs-floor" style="clip-path:${poly(fl)};transform:translateZ(11px)"></div>`);
  for (const [z, cut, lo, hi] of [[DZ, true, 0, h.PW], [QZ, false, 0, QX], [FZ, false, h.FX, h.PW]]) out.push(`<div class="vs-fill vs-deck" style="clip-path:${outline(h, z, 9, cut, lo, hi)};transform:translateZ(${z + 1}px)"></div>`);
  // the stern's flat transom, with its row of lit windows
  const b0 = h.beam(0, 0), b1 = h.beam(0, DZ);
  out.push(`<div class="vs-transom" style="left:-0.5px;top:${px(CY - b1)};width:${QZ}px;height:${px(2 * b1)};clip-path:polygon(0px ${px(b1 - b0)},${QZ}px 0px,${QZ}px ${px(2 * b1)},0px ${px(b1 + b0)})"></div>`);
  // the hold's walls: the far side, and the bulkhead at the bow end (the stern one faces away)
  const wall = DZ - FLOOR_Z;
  out.push(`<div class="vs-wall far" style="left:${h.cut.x0}px;top:${px(h.cut.y0 - wall - 0.5)};width:${h.cut.x1 - h.cut.x0}px;height:${wall}px;transform:translateZ(${FLOOR_Z}px) rotateX(-90deg)"></div>`);
  out.push(`<div class="vs-wall bow" style="left:${px(h.cut.x1 - 0.5)};top:${px(h.cut.y0)};width:${wall}px;height:${Math.round(CY + h.beam(h.cut.x1, 48) - h.cut.y0)}px;transform:translateZ(${FLOOR_Z}px) rotateY(-90deg)"></div>`);
  // a ladder down from the stern deck
  out.push(`<div class="vs-ladder" style="left:${h.x0 + 6}px;top:${CY - 30}px;width:${wall}px;height:60px;transform:translateZ(${FLOOR_Z}px) rotateY(-70deg)"></div>`);
  // the rigging
  const rigging = [];
  for (const [i, m] of masts.entries()) {
    rigging.push(`<div class="vs-rig vs-mast" style="${standing(m.x - 7, 14, m.z, m.h)}"></div>`);
    if (m.square) for (const [hw, z0, zh] of [[150, m.z + 50, 96], [110, m.z + 156, 80]]) {
      rigging.push(`<div class="vs-rig vs-sail square" style="left:${m.x}px;top:${CY - hw}px;width:${zh}px;height:${2 * hw}px;transform:translateZ(${z0}px) rotateY(-90deg)"></div>`);
    } else {
      // fore and aft: a gaff sail along the keel, aft of the mast
      const L = Math.min(190, i ? m.x - masts[i - 1].x - 30 : m.x - 20), H = m.h - 40;
      rigging.push(`<div class="vs-rig vs-sail fore-aft" style="${standing(m.x - L, L, m.z + 20, H)};clip-path:polygon(${L - 4}px 0px,0px ${px(H * 0.22)},0px ${H}px,${L - 4}px ${H}px)"></div>`);
    }
  }
  const f = masts.at(-1), J = h.PW - 4 - f.x;
  rigging.push(`<div class="vs-rig vs-jib" style="${standing(f.x, J, f.z, 220)};clip-path:polygon(0px 0px,${J}px 214px,16px 160px)"></div>`);
  const a = masts[0];
  rigging.push(`<div class="vs-rig vs-flag" style="${standing(a.x - 56, 56, a.z + a.h - 22, 22)}"></div>`);
  // fittings shown where they work: guns on the deck before the hold
  const guns = [[h.x1 + 50, CY - h.beam(h.x1 + 50, DZ) + 46], [h.x1 + 50, CY + h.beam(h.x1 + 50, DZ) - 10], [h.x1 + 112, CY - h.beam(h.x1 + 112, DZ) + 46], [h.x1 + 112, CY + h.beam(h.x1 + 112, DZ) - 10]];
  for (const [x, y] of guns) out.push(`<div class="vs-sprite" style="${billboard(x, y, (x >= h.FX ? FZ : DZ) + 1, 46)}"><img src="assets/inventory/cannon.png" alt=""></div>`);
  const anchors = {
    hull: [60, CY + h.beam(60, 40), 40],
    crew: [QX / 2, CY + 40, QZ + 26],
    guns: [h.x0 - 30, CY + h.beam(h.x0 - 30, DZ) - 20, DZ],
    rig: [f.x, CY, f.z + (f.square ? 98 : 120)],
    battery: guns[1].concat(DZ + 20),
    hold: [GRID_X + rows * CELL * 0.75, CY + COLS * CELL / 2, FLOOR_Z],
  };
  const extent = [[0, CY - h.beam(0, 0), 0], [0, CY + h.beam(0, 0), 0], [h.PW, CY, FZ], [a.x, CY, a.z + a.h], [f.x, CY - 150, f.z + 236], [f.x, CY + 150, f.z + 236], [a.x, CY + 150, a.z + 50], [a.x, CY - 110, a.z + 236]];
  return { h, html: out.join('') + rigging.join(''), anchors, extent, crewSpot: [QX / 2 + 8, CY + 20, QZ + 1] };
}

export class ShipView {
  constructor() {
    this.view = 'ship'; this.key = ''; this.size = [0, 0];
    this.el = document.createElement('div'); this.el.className = 'vessel-stage ship-view';
    this.el.innerHTML = `<div class="vs-camera"><div class="vs-plane"><div class="vs-hull"></div><div class="vs-hold"></div><div class="vs-deckfit"></div></div></div>
      <svg class="vs-leaders" aria-hidden="true"><path></path><g></g></svg>
      <div class="vs-sockets"></div>
      <div class="vs-chips"><span class="vs-title"></span><span class="vs-views"><button data-action="view" data-view="ship">Whole ship</button><button data-action="view" data-view="hold">Into the hold</button></span></div>
      <div class="vs-hint"><span>DRAG · MOVE</span><span>R OR RIGHT-CLICK · TURN</span><span>SCROLL OUT · WHOLE SHIP</span></div>`;
    this.camera = this.el.querySelector('.vs-camera'); this.plane = this.el.querySelector('.vs-plane');
    this.hull = this.el.querySelector('.vs-hull'); this.hold = this.el.querySelector('.vs-hold'); this.deckfit = this.el.querySelector('.vs-deckfit');
    this.sockets = this.el.querySelector('.vs-sockets'); this.leaders = this.el.querySelector('.vs-leaders');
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
   * makes them, so they keep its drag and drop), `opts.selected` what's picked up.
   */
  update(ship, cargo, sockets, opts = {}) {
    const rows = Math.max(2, Math.ceil(ship.holdMax / COLS));
    const key = ship.cls + ':' + rows;
    if (key !== this.key) {
      this.key = key; this.scene = sceneFor(ship.cls, rows);
      const { h } = this.scene;
      this.hull.innerHTML = this.scene.html;
      Object.assign(this.hold.style, { left: GRID_X + 'px', top: GRID_Y + 'px', width: rows * CELL + 'px', height: COLS * CELL + 'px' });
      this.plane.style.width = h.PW + 'px'; this.plane.style.height = PH + 'px';
      this.layout(true);
    }
    this.cargo = cargo; this.holdMax = ship.holdMax;
    this.hold.innerHTML = this.cells(rows, ship.holdMax, cargo, opts.selected) + (this.previewHtml || '');
    this.deckfit.innerHTML = ship.loadout.upgrades.some((id) => ITEMS['upgrade_' + id]?.slot === 'crew')
      ? `<div class="vs-sprite" style="${billboard(...this.scene.crewSpot, 52)}"><img src="assets/inventory/crew.png" alt=""></div>` : '';
    this.sockets.innerHTML = SLOT_ORDER.filter((k) => sockets[k]).map((k) => `<div class="vs-socket" data-kind="${k}">${sockets[k]}</div>`).join('');
    this.used = opts.used ?? 0;
    this.chips();
    this.placeSockets();
  }

  /** The grid's cells (buttons the ledger drops on) and a crate for each item. */
  cells(rows, holdMax, cargo, selected) {
    const out = [], covered = new Set();
    cargo.forEach((e, i) => { if (!e) return; const [w, hgt] = footprint(e); for (let r = 0; r < hgt; r++) for (let c = 0; c < w; c++) covered.add(i + r * COLS + c); });
    for (let i = 0; i < rows * COLS; i++) {
      const c = i % COLS, r = Math.floor(i / COLS), pos = `left:${r * CELL}px;top:${c * CELL}px`;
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

  /** A crate standing on cell i: its two faces the camera sees, its top, and the item's picture on top. */
  crate(e, i, { sel = false, attrs = '', tint = '' } = {}) {
    const id = entryId(e), d = ITEMS[id], icon = iconFor(id), [w, hgt] = footprint(e);
    const c = i % COLS, r = Math.floor(i / COLS);
    const L = hgt * CELL - 6, D = w * CELL - 6, z = HEIGHT[icon] || 24;      // along the keel, across the beam, up
    const S = Math.min(w, hgt) >= 2 ? 100 : Math.max(w, hgt) >= 2 ? 78 : 60;
    const tag = attrs ? 'button' : 'div';
    const label = attrs ? ` aria-label="${esc(d.name)} · ${w} × ${hgt} · hold cell ${i + 1}" title="${esc(d.name)}"` : '';
    return `<${tag} class="crate ${d.kind} ${sel ? 'selected' : ''} ${tint ? 'ghost ' + tint : ''}" ${attrs}${label} style="left:${r * CELL + 3}px;top:${c * CELL + 3}px;width:${L}px;height:${D}px">`
      + `<i class="near" style="top:${D}px;width:${L}px;height:${z}px"></i>`
      + `<i class="aft" style="left:-${z}px;width:${z}px;height:${D}px"></i>`
      + `<i class="lid" style="transform:translateZ(${z}px)"><b style="background:${BAND[d.kind] || BAND.loot}"></b></i>`
      + `<i class="pic" style="left:${px(L / 2 - S / 2)};top:${px(D / 2 - S)};width:${S}px;height:${S}px;transform:translateZ(${z + 1}px) rotateZ(45deg) rotateX(-60deg)"><img src="assets/inventory/${icon}.png" alt=""></i>`
      + `</${tag}>`;
  }

  /** Show where a dragged item would go: `entry` at cell `index`, green if it fits. Null clears it. */
  preview(entry, index, ok) {
    const html = entry == null || index == null ? '' : this.crate(entry, index, { tint: ok ? 'fits' : 'blocked' });
    if (html === (this.previewHtml || '')) return;
    this.previewHtml = html;
    this.hold.querySelector('.crate.ghost')?.remove();
    if (html) this.hold.insertAdjacentHTML('beforeend', html);
  }

  /** Where a point on the plane lands on the stage under camera `cam`. */
  project([x, y, z], cam) {
    const dx = x - this.scene.h.PW / 2, dy = y - CY, [W, H] = this.size;
    return [W / 2 + cam.tx + cam.s * COS * (dx + dy), H / 2 + cam.ty + cam.s * (ISO_Y * (dy - dx) - LIFT * z)];
  }

  /** The camera that fits points into a rectangle of the stage. */
  fit(points, [rx0, ry0, rx1, ry1]) {
    const id = { tx: 0, ty: 0, s: 1 }, P = points.map((p) => this.project(p, id));
    const xs = P.map((p) => p[0]), ys = P.map((p) => p[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    const s = Math.min((rx1 - rx0) / (bx1 - bx0), (ry1 - ry0) / (by1 - by0), 1.6);
    const [W, H] = this.size;
    return { s, tx: (rx0 + rx1) / 2 - W / 2 - s * ((bx0 + bx1) / 2 - W / 2), ty: (ry0 + ry1) / 2 - H / 2 - s * ((by0 + by1) / 2 - H / 2) };
  }

  layout(force = false) {
    if (!this.scene) return;
    const W = this.el.clientWidth, H = this.el.clientHeight;
    if (!W || !H || (!force && W === this.size[0] && H === this.size[1])) return;
    this.size = [W, H];
    const { h } = this.scene, rows = h.rows;
    this.plane.style.left = px(W / 2 - h.PW / 2); this.plane.style.top = px(H / 2 - CY);
    this.camera.style.transformOrigin = `${px(W / 2)} ${px(H / 2)}`;
    const side = Math.min(150, W * 0.18);
    this.cams = {
      ship: this.fit(this.scene.extent, [side, 44, W - side, H - 16]),
      hold: this.fit([[GRID_X, GRID_Y, FLOOR_Z], [GRID_X + rows * CELL, GRID_Y, FLOOR_Z], [GRID_X + rows * CELL, GRID_Y + COLS * CELL, FLOOR_Z], [GRID_X, GRID_Y + COLS * CELL, FLOOR_Z], [h.cut.x0, h.cut.y0, DZ], [h.cut.x1, h.cut.y0, DZ]], [24, 48, W - 24, H - 44]),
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
