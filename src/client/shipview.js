/**
 * The inventory's ship: her portrait. Her real model, the slices the game stacks
 * at sea, drawn big on moving water by src/client/shipstack.js. She can be
 * turned by dragging. The ledger (src/client/inventory.js) lists her equipment
 * slots beside her, and as the pointer goes over one it calls setView with
 * that part: the camera goes in on it and her sails come in out of the way.
 *
 * Coordinates are the model's: units of half an art px from the hull's centre,
 * u across, v towards the bow, z up (see shipstack.js).
 */
import { CLASSES } from '../ships.js';
import { loadShip, ShipGL, SQUASH, LIFT } from './shipstack.js';
import { fitLook } from './fitlook.js';

const TAU = 2 * Math.PI, rad = (d) => d * Math.PI / 180;
// As first seen she lies bow up and to the left, a third of a turn round from nose-down:
// the camera sees her quarter, one whole side and the stern.
const YAW = rad(120);
// The parts of her the camera can go in on, and how she is turned to show each: her broadside for
// the guns, her stern for the crew's quarters, her bow for the chasers.
const TURNED = { battery: rad(118), guns: rad(-28), crew: rad(158), hull: rad(96), rig: rad(128) };
const GLIDE = 620;                        // ms the camera takes between views
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Where a point of her lies on the screen, in units from the hull's centre, turned by yaw. */
function screen([u, v, z], yaw) {
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  return [u * cs - v * sn, (u * sn + v * cs) * SQUASH - z * LIFT];
}

/** Where things are aboard her, and the room she needs to turn in. */
function sceneFor(model) {
  const hull = model.hull, m = hull.m, res = m.res || 1, H = m.hull || {}, k = hull.vs * res;      // units to the art px
  const beam = (H.beam ?? hull.w / 4 / res) * k, bow = (H.bow ?? hull.h / 2 / res) * k, stern = (H.stern ?? -hull.h / 2 / res) * k;
  const rail = H.rail?.length ? H.rail : [[0, 0, 6]], top = (i) => rail[i][2] * k, mid = rail.length >> 1;
  const mast = model.rigs.filter((r) => r.m.kind !== 'flag').sort((a, b) => b.m.along - a.m.along)[0];
  const guns = H.guns?.length ? H.guns : [0];
  const anchors = {
    hull: [beam * 0.72, bow * 0.45, 5],
    crew: [0, stern * 0.72, top(0) - 2],
    guns: [0, bow * 0.80, top(rail.length - 1)],
    rig: mast ? [0, mast.m.along * k, ((mast.m.zBase || 0) + mast.count * 0.45) * mast.vs] : [0, 0, 40],
    battery: [beam - 3, guns[guns.length >> 1] * k, top(mid) - 1],
  };
  // how far anything of her reaches from the mast line, and how tall she stands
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
  return { anchors, reach, tall };
}

export class ShipView {
  /** opts.bare: the ship alone on the page, without the sea (the ledger's carousels). */
  constructor(opts = {}) {
    this.bare = !!opts.bare;
    this.view = 'ship'; this.art = ''; this.size = [0, 0]; this.scenes = new Map(); this.labels = {};
    this.yaw = YAW; this.cam = null; this.drift = [0, 0]; this.last = 0;
    this.el = document.createElement('div'); this.el.className = 'vessel-stage ship-view loading';
    this.el.innerHTML = '<canvas class="vs-gl"></canvas><div class="vs-chips"><span class="vs-title"></span></div>';
    this.canvas = this.el.querySelector('.vs-gl');
    if (this.bare) this.el.classList.add('bare');
    try { this.gl = new ShipGL(this.canvas, { bare: this.bare }); } catch (e) { console.error(e); this.el.classList.add('no-gl'); }
    // dragging the water or the ship turns her
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.vessel-condition, .vessel-stats')) return;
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

  /** 'ship' for the whole of her, or the part to go in on: one of TURNED's. */
  setView(v) {
    if (!this.labels[v] || !TURNED[v]) v = 'ship';
    if (v === this.view) return;
    this.view = v;
    this.el.classList.toggle('ship-view', v === 'ship'); this.el.classList.toggle('part-view', v !== 'ship');
    this.aim();
  }

  /**
   * Redraw for the ship as she is: `ship` the player's ship (her class), `labels` the parts of her that can be
   * looked at, by part: what each is called. opts: `home` whether she lies in harbour (sails furled, still water) or is at sea.
   */
  update(ship, labels, opts = {}) {
    const art = (CLASSES[ship.cls] || CLASSES.sloop).art, was = this.home;
    this.home = !!opts.home; this.labels = labels;
    if (!labels[this.view]) this.setView('ship');
    // she is drawn as she is fitted (src/client/fitlook.js): a fitting that shows is a stack of its own, loaded with her
    this.look = fitLook(ship.loadout);
    const key = [art, ...this.look.fits].join(' ');
    if (key !== this.art) { this.art = key; this.show(art, this.look.fits); }
    this.chips();
    if (was !== this.home && this.cam) this.aim(); else this.run();      // her sails are set at sea and furled at home
  }

  /** Bring the ship up: from those already fitted out, or by loading her slices. */
  show(art, fits = []) {
    const key = [art, ...fits].join(' ');
    const mount = (scene) => {
      this.scene = scene;
      this.gl?.setShip(scene.model);
      this.el.classList.remove('loading');
      this.cam = null;
      this.layout(true);
    };
    if (this.scenes.has(key)) return mount(this.scenes.get(key));
    this.el.classList.add('loading');
    loadShip(art, fits).then((model) => {
      const scene = { ...sceneFor(model), model };
      this.scenes.set(key, scene);
      if (this.art === key) mount(scene);
    }).catch((e) => console.error('The ship could not be drawn:', e));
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
   * stage that point sits (`at`, px), px to the unit, her yaw, and how far her sails are set.
   */
  shot() {
    const { anchors, reach, tall } = this.scene, [W, H] = this.size, v = this.view;
    if (v !== 'ship') {
      const s = Math.max(4.5, Math.min(9, W / 62, H / 44));
      return { look: anchors[v], at: [W / 2, H * (v === 'rig' ? 0.5 : 0.56)], s, yaw: TURNED[v], set: 0 };      // her sails come in, to show what is under them
    }
    // the whole of her, with room to turn: her masts stand over her middle, so she is as tall as they are and half her length below
    const s = Math.min((W - 40) / (2 * reach), (H - 64) / (tall + reach * SQUASH));
    return { look: [0, 0, 0], at: [W / 2, 46 + tall * s + (H - 64 - (tall + reach * SQUASH) * s) / 2], s, yaw: this.yaw, set: this.home ? 0 : 1 };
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
    this.yaw = this.cam.yaw;
    this.chips();
    this.run();
  }

  chips() {
    this.el.querySelector('.vs-title').textContent = this.view === 'ship' ? 'DRAG TO TURN HER' : (this.labels[this.view] || '').toUpperCase();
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
    if (!this.glide && !this.turning && this.drawn && now - this.last < 30) return this.run();
    const dt = Math.min(0.1, (now - (this.last || now)) / 1000);
    this.last = now;
    if (this.glide) {
      const { from, to, t0 } = this.glide, k = Math.min(1, (now - t0) / GLIDE), e = ease(k), mix = (a, b) => a + (b - a) * e;
      this.cam = {
        look: from.look.map((a, i) => mix(a, to.look[i])), at: from.at.map((a, i) => mix(a, to.at[i])),
        s: Math.exp(mix(Math.log(from.s), Math.log(to.s))), yaw: mix(from.yaw, to.yaw), set: mix(from.set, to.set),
      };
      this.yaw = this.cam.yaw;
      if (k >= 1) { this.cam = to; this.glide = null; }
    } else this.cam.yaw = this.yaw;
    const { look, at, s, yaw, set } = this.cam, [W, H] = this.size;
    const [lx, ly] = screen(look, yaw), x = at[0] - lx * s, y = at[1] - ly * s;      // where the hull's centre is on the stage
    // at sea she is under way: the water slides aft
    if (!this.home) { this.drift[0] += -Math.sin(yaw) * 7 * dt; this.drift[1] += Math.cos(yaw) * 7 * dt; }
    if (this.gl) {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.gl.resize(Math.round(W * dpr), Math.round(H * dpr));
      this.gl.draw({ cam: [x * dpr, y * dpr, s * dpr], yaw, set, px: dpr, time: now / 1000, drift: this.drift, lively: this.home ? 0 : 1, look: this.look });
    }
    this.drawn = true;
    this.run();
  }
}
