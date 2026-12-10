/**
 * What the game sounds like: which sound goes with each thing that happens,
 * and how loud each ambience is from moment to moment. The engine that plays
 * them is src/client/audio.js; the sounds themselves are made by
 * tools/build_sfx.py.
 *
 * main.js calls event() for every shot, hit and splash as it is drawn, frame()
 * once a frame with what it knows, and ui() for the interface. Everything else
 * (the anchor going down, sails being set, a fire catching, a cannonball
 * whistling past) is noticed here by watching our own ship change.
 */
import { Audio } from './audio.js';
import { SAIL_SPEED, clamp } from '../sim/ship.js';
import { balls } from './fx.js';

const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const BEDS = ['amb_ocean', 'amb_wind', 'amb_wash', 'amb_creak', 'amb_luff', 'amb_fire', 'amb_pumps', 'amb_surf', 'amb_harbour', 'amb_jungle', 'amb_lap', 'amb_cabin', 'amb_raid'];

export class Soundscape {
  constructor() {
    this.audio = new Audio();
    this.mode = 'opening';                    // 'opening' (the chart), 'sea' or 'ashore'
    this.prev = null;                         // our ship as she was last frame
    this.timers = { gull: rand(2, 5), creak: rand(2, 5), slap: rand(1, 3), whistle: 0, tack: 0, grind: 0, dump: 0 };
    const unlock = () => this.audio.unlock();
    for (const e of ['pointerdown', 'pointerup', 'keydown', 'touchend']) window.addEventListener(e, unlock, { capture: true });
  }

  get muted() { return this.audio.muted; }
  toggleMute() { this.audio.unlock(); this.audio.setMuted(!this.audio.muted); return this.audio.muted; }

  /** An interface sound: click, paper, page, quill, bell, coins, oars. */
  ui(name, vol = 1) { this.audio.play(name, { ui: true, vol, voices: 3 }); }

  /** A gun going off at (x, y): close guns crack and boom, far ones roll in muffled. */
  gun(x, y, delay = 0, fort = false) {
    const a = this.audio, d = a.dist(x, y);
    if (fort) return a.play('cannon_fort', { x, y, delay, range: 420, voices: 4, spread: 0.06 });
    if (d < 420) a.play('cannon_near', { x, y, delay, range: 340, voices: 10, spread: 0.08 });
    else a.play('cannon_far', { x, y, delay, range: 650, vol: 0.9, voices: 6, spread: 0.08 });
  }

  /** Something the server says happened, as it is drawn at (x, y). own: it is our ship's. */
  event(ev, x, y, own) {
    const a = this.audio;
    switch (ev.t) {
      case 'shot': {
        if (!ev.ship) { this.gun(x, y, 0, true); break; }
        // a broadside goes off as a ripple down the side, not all in one crack
        const guns = ev.end ? 1 : Math.max(1, Math.round(ev.balls.length / (ev.ammo === 'grape' ? 4 : 1)));
        let t = 0;
        for (let i = 0; i < Math.min(guns, 6); i++) { this.gun(x, y, t); t += rand(0.05, 0.16); }
        if (own) for (const [id] of ev.balls) { const b = balls.get(id); if (b) b.own = true; }
        break;
      }
      case 'hit':
        if (ev.k === 'hull') a.play('hit_hull', { x, y, range: own ? 400 : 260, voices: 6 });
        else if (ev.k === 'rig') a.play('hit_rig', { x, y, range: 240, vol: 0.9, voices: 4 });
        else if (ev.k === 'land') a.play('hit_land', { x, y, range: 220, vol: 0.9, voices: 4 });
        else a.play('splash', { x, y, range: 200, vol: 0.75, voices: 8 });
        break;
      case 'ram': {
        // the crunch: a heavy blow is deeper and louder, with the timbers groaning after it
        const p = ev.p, range = own ? 450 : 300;
        a.play('hit_hull', { x, y, range, vol: 0.5 + 0.6 * p, rate: 1.05 - 0.4 * p, voices: 4 });
        if (p > 0.25) a.play('hit_hull', { x, y, range, vol: 0.4 + 0.5 * p, rate: 0.8 - 0.25 * p, delay: 0.05, voices: 4 });
        if (p > 0.15) a.play('grind', { x, y, range, vol: 0.4 + 0.6 * p, delay: 0.04, voices: 2 });
        if (p > 0.35) a.play('creak', { x, y, range, vol: 0.5 + 0.5 * p, rate: 0.8, delay: 0.35, voices: 2 });
        if (p > 0.45) a.play('splash', { x, y, range: 220, vol: 0.8, delay: 0.1, voices: 8 });
        break;
      }
      case 'scrape': a.play('grind', { x, y, range: own ? 320 : 200, vol: 0.3 + 0.5 * ev.p, rate: 1.1, voices: 2 }); break;
      case 'splash': a.play('splash', { x, y, range: 200, vol: 0.75, voices: 8 }); break;
      case 'volley': a.play('swivel', { x, y, range: 260, vol: 0.8, voices: 4 }); break;
      case 'fell': a.play('mast_fall', { x, y, range: 420, voices: 2, spread: 0.03 }); break;
      case 'boom': a.play('explosion', { x, y, range: 700, voices: 3, spread: 0.04 }); break;
      case 'sinking': a.play('sinking', { x, y, range: own ? 600 : 360, voices: 3, spread: 0.03 }); break;
    }
  }

  /** The news and the hit feed: a cheer when we sink someone, a bell for good news at the cove. */
  message(ev) {
    const text = ev.text || '';
    if (ev.t === 'feed' && !ev.us && ev.big && /sinking|magazine/i.test(text)) setTimeout(() => this.ui('cheer', 0.7), 900);
    else if (ev.t === 'toast') {
      if (/anchor cut away/i.test(text)) this.audio.play('rope_cut', { voices: 2 });
      else if (/finished|beaten off/i.test(text)) this.ui('bell', 0.8);
      else if (/raiding your|carried off/i.test(text)) this.ui('bell', 1);
      else if (/Hauled aboard/i.test(text)) this.audio.play('crates', { vol: 0.9, voices: 2 });
      else if (/strikes her colours|is carried/i.test(text)) this.ui('cheer', 0.8);
    }
  }

  /**
   * Once a frame. s: { dt, cam, toScreen, width, me (our sim Ship), view (her
   * ShipView), views, profile, chart, ports, cays (those near), raid (0..1: how loud a raid ashore is) }
   */
  frame(s) {
    const a = this.audio, dt = s.dt;
    a.listen(s.cam.x, s.cam.y, s.toScreen, s.width);
    const want = Object.fromEntries(BEDS.map((b) => [b, 0]));

    if (this.mode === 'opening') want.amb_cabin = 0.55;
    else if (this.mode === 'ashore') {
      want.amb_jungle = 0.55; want.amb_surf = 0.3; want.amb_lap = 0.25;
      if (s.raid) want.amb_raid = 0.4 * s.raid;
    } else if (s.me) this.atSea(s, want);

    for (const b of BEDS) a.bed(b, want[b]);
    a.update(dt);
  }

  atSea(s, want) {
    const a = this.audio, dt = s.dt, me = s.me, v = s.view, T = this.timers;
    // how near our ship is to where we're listening (it isn't, in the free camera)
    const dOwn = Math.hypot(me.x - s.cam.x, me.y - s.cam.y), near = 1 / (1 + (dOwn / 260) ** 2);
    const way = clamp(me.speed / SAIL_SPEED[2], 0, 1.2);
    const set = Math.max(me.set[0], me.set[1]);
    const afloat = !me.sinking;

    // the land: the nearest coast or cay, and the nearest port
    let coast = s.chart.dist(s.cam.x, s.cam.y);
    for (const c of s.cays) coast = Math.min(coast, Math.hypot(c.x - s.cam.x, c.y - s.cam.y) - c.r);
    let port = Infinity;
    for (const p of s.ports) port = Math.min(port, Math.hypot(p.x - s.cam.x, p.y - s.cam.y));

    want.amb_ocean = 0.5 - 0.2 * smooth(400, 60, coast);
    want.amb_surf = 0.75 * smooth(420, 40, coast);
    want.amb_harbour = 0.6 * smooth(750, 180, port);
    want.amb_wind = 0.14 + (afloat ? 0.3 * set * near + 0.12 * way * near : 0);
    if (afloat) {
      want.amb_wash = 0.7 * Math.min(1, way) ** 1.3 * near;
      want.amb_creak = (0.22 + 0.2 * Math.min(1, way) + Math.min(0.3, Math.abs(v.roll) * 3)) * near;
      want.amb_luff = 0.8 * v.flap * set * near;
      want.amb_lap = 0.5 * smooth(0.25, 0, way) * near;
      if (me.water > 0.5) want.amb_pumps = (0.35 + 0.4 * Math.min(1, me.water / 40)) * near;
    }
    if (s.raid) want.amb_raid = 0.45 * s.raid;   // a raid on a cove (1), or a landing party's fight ashore, by how near it is
    // fires: ours, and the loudest of anyone else's in earshot
    let fire = me.fire > 0 && afloat ? (0.35 + 0.65 * me.fire) * near : 0;
    for (const o of s.views.values()) {
      if (o === v || !(o.ship.fire > 0) || o.ship.sinking) continue;
      const d = Math.hypot(o.x - s.cam.x, o.y - s.cam.y);
      fire = Math.max(fire, (0.35 + 0.65 * o.ship.fire) / (1 + (d / 200) ** 2));
    }
    want.amb_fire = fire;

    // what our own ship is doing, noticed by how she changed since last frame
    const p = this.prev, at = { x: me.x, y: me.y };
    const lost = me.anchors.port.lost + me.anchors.starboard.lost;   // an anchor cut away isn't weighed
    if (p && p.id === me.id && afloat) {
      if (me.sail > p.sail) a.play('sails_set', { ...at, range: 300, vol: 0.85, voices: 2 });
      else if (me.sail < p.sail) a.play('sails_furl', { ...at, range: 300, vol: 0.85, voices: 2 });
      if (me.anchored && !p.anchored) a.play('anchor_drop', { ...at, range: 300, voices: 2 });
      else if (!me.anchored && p.anchored && !p.club && lost === p.lost) a.play('anchor_weigh', { ...at, range: 300, vol: 0.9, voices: 1 });
      if (me.fire > 0 && !(p.fire > 0)) a.play('fire_start', { ...at, range: 300, voices: 2 });
      if (me.cargo > p.cargo + 0.5 && !s.profile?.atPort && !s.profile?.atBase) a.play('crates', { ...at, range: 300, voices: 2 });
      // cargo going over the side: a splash astern every second or so while they heave
      T.dump -= dt;
      if (me.jettison && T.dump <= 0) { a.play('splash', { ...at, range: 300, vol: 0.6, voices: 2 }); a.play('crates', { ...at, range: 300, vol: 0.5, voices: 2 }); T.dump = 1.2; }
      // the yards come round: a tack or a gybe
      T.tack -= dt;
      const side = Math.sign(v.brace) || p.side;
      if (side !== p.side && set > 0.3 && T.tack <= 0) { a.play('tack', { ...at, range: 300, vol: 0.8, voices: 1 }); T.tack = 4; }
      p.side = side;
      // grinding along a shore or a cay
      T.grind -= dt;
      const r = me.info.beam * 0.8 + 2;
      const aground = me.speed > 3 && (s.chart.dist(me.x, me.y) < r || s.cays.some((c) => Math.hypot(c.x - me.x, c.y - me.y) < c.r + r));
      if (aground && T.grind <= 0) { a.play('grind', { ...at, range: 300, voices: 1 }); T.grind = 2.5; }
    }
    if (s.profile && this.gold !== undefined && s.profile.gold > this.gold) this.ui('coins');
    this.gold = s.profile?.gold;
    this.prev = {
      id: me.id, sail: me.sail, anchored: me.anchored, club: me.club, fire: me.fire, cargo: me.cargo, lost,
      side: p?.side ?? (Math.sign(v.brace) || 1),
    };

    // now and then: a timber groans, a wave slaps the side, a gull calls off the shore
    if (afloat && near > 0.3) {
      if ((T.creak -= dt * (0.6 + way + Math.abs(v.roll) * 6)) <= 0) { a.play('creak', { vol: 0.35 + 0.25 * Math.random(), spread: 0.12, voices: 2 }); T.creak = rand(3, 8); }
      if (way > 0.08 && (T.slap -= dt * (0.5 + way)) <= 0) { a.play('slap', { vol: 0.25 + 0.3 * Math.min(1, way), spread: 0.1, voices: 2 }); T.slap = rand(2, 5); }
    }
    if ((coast < 450 || port < 800) && (T.gull -= dt) <= 0) {
      const g = Math.random() * Math.PI * 2;
      a.play('gull', { x: s.cam.x + Math.cos(g) * rand(60, 220), y: s.cam.y + Math.sin(g) * rand(60, 220), range: 260, vol: 0.45, spread: 0.1, voices: 2 });
      T.gull = rand(3, 10);
    }
    // a cannonball that isn't ours flies close past our ship
    T.whistle -= dt;
    if (afloat && T.whistle <= 0) {
      for (const b of balls.values()) {
        if (b.own || b.heard || b.z < 1) continue;
        if (Math.hypot(b.x - v.x, b.y - v.y) < 45) { b.heard = true; a.play('whistle', { x: b.x, y: b.y, range: 200, vol: 0.8, voices: 3 }); T.whistle = 0.15; break; }
      }
    }
  }
}
