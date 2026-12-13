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
import { LootSound } from './lootsound.js';
import { SAIL_SPEED, clamp } from '../sim/ship.js';
import { balls } from './fx.js';

const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const BEDS = ['amb_ocean', 'amb_wind', 'amb_wash', 'amb_creak', 'amb_luff', 'amb_fire', 'amb_pumps', 'amb_surf', 'amb_harbour', 'amb_jungle', 'amb_lap', 'amb_cabin', 'amb_raid', 'amb_melee'];

export class Soundscape {
  constructor() {
    this.audio = new Audio();
    this.loot = new LootSound(this.audio);     // searching boxes adrift, and things moved in the inventory (src/client/lootsound.js)
    this.mode = 'opening';                    // 'opening' (the chart), 'sea' or 'ashore'
    this.prev = null;                         // our ship as she was last frame
    this.fights = new Map();                  // boardings in earshot: boarder's ship id -> { at, own, x, y, age, over, clash, shot }
    this.cheerAfter = 0;                      // no "she's sinking" cheer on top of a boarding's victory
    this.talk = { busy: 0, last: new Map() }; // the crew's voices: one at a time, and nobody repeats himself too often
    this.near = 1;                            // how near our ship is to the camera: her people are only heard near her
    this.side = localStorage.getItem('pirate.side') || null;   // 'crown' or 'pirate' once we've taken a side: the captain speaks for it
    this.timers = { gull: rand(2, 5), creak: rand(2, 5), slap: rand(1, 3), whistle: 0, tack: 0, grind: 0, dump: 0 };
    const unlock = () => this.audio.unlock();
    for (const e of ['pointerdown', 'pointerup', 'keydown', 'touchend']) window.addEventListener(e, unlock, { capture: true });
  }

  get muted() { return this.audio.muted; }
  toggleMute() { this.audio.unlock(); this.audio.setMuted(!this.audio.muted); return this.audio.muted; }

  /**
   * How a captain from `origin` sounds (the opening's choice of where you hail
   * from): one of their lines, cutting off the last one. Resolves once it plays.
   */
  async preview(origin, line = 'vo_setsail') {
    const a = this.audio, name = `${line}.${origin}`, ask = this.asked = {};
    a.unlock();
    try { this.previewing?.stop(); } catch { /* already over */ }
    this.previewing = null;
    await a.fetch(name);
    if (ask !== this.asked) return null;      // another was asked for while this one loaded
    return (this.previewing = a.play(name, { vol: 0.9, voices: 1, spread: 0 }) || null);
  }

  /** An interface sound: click, paper, page, quill, bell, coins, oars. */
  ui(name, vol = 1) { this.audio.play(name, { ui: true, vol, voices: 3 }); }

  /**
   * One of our people says something (the vo_ sounds: captain, bosun and crew).
   * o: { chance (that he speaks up at all), cool (s before that line again),
   * prio (0 chatter, 1 orders, 2 alarms, 3 must be heard: talks over the rest), delay,
   * sided (how often the captain uses their side's own line, where there is one) }
   */
  say(name, o = {}) {
    const now = performance.now(), T = this.talk, prio = o.prio ?? 1;
    if (this.near < 0.15 || Math.random() > (o.chance ?? 1)) return;
    if (now < T.busy && prio < 3) return;
    if (now - (T.last.get(name) ?? -1e9) < (o.cool ?? 12) * 1000 && prio < 3) return;
    if (this.audio.play(this.audio.voiced(name, this.side, o.sided ?? 0.4), { vol: 0.9 * Math.min(1, this.near * 1.2), voices: 1, spread: 0.02, delay: o.delay ?? 0 })) {
      T.last.set(name, now);
      T.busy = now + (o.delay ?? 0) * 1000 + 2600;
    }
  }

  /** Our side now ('crown', 'pirate' or none), remembered so the first order of the next voyage is in its words. */
  setSide(f) {
    const side = f === 'crown' || f === 'pirate' ? f : null;
    if (side === this.side) return;
    this.side = side;
    if (side) localStorage.setItem('pirate.side', side); else localStorage.removeItem('pirate.side');
  }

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
        if (own) {
          for (const [id] of ev.balls) { const b = balls.get(id); if (b) b.own = true; }
          if (!ev.end) this.say('vo_fire', { chance: 0.35, cool: 10, sided: 0.3 });
        }
        break;
      }
      case 'keg':                                         // a powder keg going over the stern
        a.play('splash', { x, y, range: 200, vol: 0.55, rate: 1.3, voices: 8 });
        break;
      case 'hit':
        if (ev.k === 'hull') { a.play('hit_hull', { x, y, range: own ? 400 : 260, voices: 6 }); if (own) this.say('vo_hit', { chance: 0.5, cool: 9, prio: 2, delay: 0.3 }); }
        else if (ev.k === 'rig') a.play('hit_rig', { x, y, range: 240, vol: 0.9, voices: 4 });
        else if (ev.k === 'land') a.play('hit_land', { x, y, range: 220, vol: 0.9, voices: 4 });
        else if (ev.k === 'keg') {                        // a powder keg going off at the waterline
          a.play('explosion', { x, y, range: 520, vol: 0.95, rate: 0.9, voices: 3 });
          a.play('splash', { x, y, range: 260, vol: 1, delay: 0.08, voices: 8 });
          if (ev.on) a.play('hit_hull', { x, y, range: 360, voices: 6 });
        }
        else if (ev.k === 'bomb') {                       // a mortar's bomb bursting
          a.play('explosion', { x, y, range: 420, vol: 0.7, rate: 1.25, voices: 3 });
          if (ev.on) a.play('hit_hull', { x, y, range: 320, voices: 6 }); else a.play('splash', { x, y, range: 200, vol: 0.8, voices: 8 });
        }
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
      case 'volley': {
        // across the rails in a boarding, it is pistols and muskets fired point blank, not swivels
        const fight = [...this.fights.values()].find((f) => !f.over && (f.id === ev.ship || f.at === ev.ship));
        if (!fight) { a.play('swivel', { x, y, range: 260, vol: 0.8, voices: 4 }); break; }
        for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) {
          a.play(Math.random() < 0.6 ? 'pistol_shot' : 'musket_shot', { x: fight.x + rand(-8, 8), y: fight.y + rand(-8, 8), range: 220, vol: 0.6, delay: rand(0, 0.7), voices: 6, spread: 0.08 });
        }
        break;
      }
      case 'board': {
        // grapnels over, the hulls ground together, the planks crash down and the boarders go across roaring
        this.fights.set(ev.ship, { id: ev.ship, at: ev.at, own, x, y, age: 0, over: false, clash: 1.8, shot: 2.4 });
        if (own) this.say('vo_board', { prio: 3, sided: 0.6 });
        a.play('board_grapple', { x, y, range: 320, voices: 2 });
        a.play('gangplank', { x, y, range: 280, vol: 0.85, delay: 1.5, voices: 3 });
        a.play('gangplank', { x, y, range: 280, vol: 0.75, delay: 1.85, voices: 3 });
        a.play('board_charge', { x, y, range: 340, delay: 2.0, voices: 2, spread: 0.04 });
        break;
      }
      case 'boardEnd': { const f = this.fights.get(ev.ship); if (f) f.over = true; break; }
      case 'rising':
        // the prisoners rise on a prize: a roar below decks, and pistols fired
        a.play('board_charge', { x, y, range: 360, vol: 0.8, rate: 1.1, voices: 2, spread: 0.05 });
        for (let i = 0; i < 4; i++) a.play(Math.random() < 0.6 ? 'pistol_shot' : 'musket_shot', { x: x + rand(-8, 8), y: y + rand(-8, 8), range: 300, vol: 0.6, delay: 0.4 + rand(0, 1.4), voices: 6, spread: 0.08 });
        break;
      case 'fell': a.play('mast_fall', { x, y, range: 420, voices: 2, spread: 0.03 }); if (own) this.say('vo_mast', { prio: 2, delay: 0.4 }); break;
      case 'boom': a.play('explosion', { x, y, range: 700, voices: 3, spread: 0.04 }); break;
      case 'sinking': a.play('sinking', { x, y, range: own ? 600 : 360, voices: 3, spread: 0.03 }); if (own) this.say('vo_abandon', { prio: 3, delay: 0.5 }); break;
    }
  }

  /** The news and the hit feed: a cheer when we sink someone, a bell for good news at the cove. */
  message(ev) {
    const text = ev.text || '';
    const own = [...this.fights.values()].find((f) => f.own && !f.over);
    if (ev.t === 'feed' && own && /Cut down in the boarding|Boarders fall/.test(text)) {
      // men going down on her deck: a cry and a body on the planks for each (a few at most)
      for (let i = 0; i < Math.min(3, ev.n || 1); i++) {
        const at = { x: own.x + rand(-10, 10), y: own.y + rand(-10, 10), range: 200, voices: 4, delay: rand(0, 0.8), spread: 0.08 };
        this.audio.play('fall_cry', { ...at, vol: 0.6 });
        this.audio.play('body_fall', { ...at, vol: 0.55, delay: at.delay + 0.25 });
      }
    } else if (ev.t === 'feed' && !ev.us && ev.big && /sinking|magazine/i.test(text)) {
      if (performance.now() > this.cheerAfter) { setTimeout(() => this.ui('cheer', 0.7), 900); this.say('vo_enemy_sinking', { chance: 0.8, cool: 15, prio: 2, delay: 0.3 }); }
    }
    else if (ev.t === 'toast') {
      if (/anchor cut away/i.test(text)) this.audio.play('rope_cut', { voices: 2 });
      else if (/finished|beaten off/i.test(text)) this.ui('bell', 0.8);
      else if (/raiding your|carried off/i.test(text)) this.ui('bell', 1);
      else if (/Hauled aboard/i.test(text)) { this.audio.play('crates', { vol: 0.9, voices: 2 }); this.say('vo_plunder', { chance: 0.7, cool: 20, delay: 0.6 }); }
      else if (/strikes her colou?rs|is carried/i.test(text)) this.victory();
      else if (/Boarders thrown back/i.test(text)) this.repelled();
      else if (/Cut the lashings/i.test(text)) { this.audio.play('rope_cut', { voices: 2 }); this.audio.play('rope_cut', { voices: 2, delay: 0.4 }); }
    }
  }

  /** Our boarders carried her: the fight dies, three huzzahs, the bell, and the trumpets. */
  victory() {
    for (const f of this.fights.values()) if (f.own) f.over = true;
    this.cheerAfter = performance.now() + 9000;
    const a = this.audio;
    this.say('vo_board_win', { prio: 3 });
    a.play('huzzah', { vol: 0.95, voices: 1, spread: 0.02, delay: 1.5 });
    a.play('bell_victory', { vol: 0.5, voices: 1, delay: 2.1, spread: 0 });
    a.play('fanfare_victory', { vol: 0.75, voices: 1, delay: 2.6, spread: 0 });
  }

  /** Our boarders were thrown back: they scramble home, the lashings are hacked through, a sombre drum. */
  repelled() {
    for (const f of this.fights.values()) if (f.own) f.over = true;
    const a = this.audio;
    this.say('vo_board_lost', { prio: 3 });
    a.play('board_repelled', { vol: 0.9, voices: 1, delay: 0.3 });
    a.play('fanfare_repelled', { vol: 0.55, voices: 1, delay: 1.6, spread: 0 });
  }

  /** The boardings in earshot: the melee swells and fades with each, and blades and shots ring out of it. */
  fightsFrame(s, want) {
    // by the clock, not the frame: the fight on the server runs in real time however slowly we draw
    const a = this.audio, now = performance.now() / 1000, dt = Math.min(1, now - (this.fightAt ?? now));
    this.fightAt = now;
    for (const [id, f] of this.fights) {
      const at = s.boardings?.find((b) => b.id === id);
      if (at) { f.x = at.x; f.y = at.y; }
      f.age += dt;
      if (f.over) { f.fade = (f.fade || 0) + dt; if (f.fade > 3) this.fights.delete(id); }
      if (f.age > 60) { this.fights.delete(id); continue; }
      // the planks are across after about two seconds: then it is all at once, until it's over
      const level = smooth(1.6, 3.2, f.age) * (f.over ? Math.max(0, 1 - f.fade / 1.2) : 1);
      const d = Math.hypot(f.x - s.cam.x, f.y - s.cam.y);
      want.amb_melee = Math.max(want.amb_melee, 0.8 * level / (1 + (d / 240) ** 2));
      if (level < 0.5) continue;
      if ((f.clash -= dt) <= 0) {
        a.play(Math.random() < 0.18 ? 'sword_fight' : 'sword_clash', { x: f.x + rand(-12, 12), y: f.y + rand(-12, 12), range: 200, vol: 0.55, voices: 5, spread: 0.12 });
        f.clash = rand(0.2, 0.6);
      }
      if ((f.shot -= dt) <= 0) {
        a.play(Math.random() < 0.7 ? 'pistol_shot' : 'musket_shot', { x: f.x + rand(-12, 12), y: f.y + rand(-12, 12), range: 220, vol: 0.5, voices: 6, spread: 0.08 });
        f.shot = rand(0.7, 2.2);
      }
    }
  }

  /**
   * Once a frame. s: { dt, cam, toScreen, width, me (our sim Ship), view (her
   * ShipView), views, profile, chart, ports, cays (those near), raid (0..1: how loud a raid ashore is),
   * boardings ([{ id: the boarder's ship, x, y }]: where each boarding in sight is fought) }
   */
  frame(s) {
    const a = this.audio, dt = s.dt;
    a.listen(s.cam.x, s.cam.y, s.toScreen, s.width);
    const want = Object.fromEntries(BEDS.map((b) => [b, 0]));

    if (this.mode === 'ashore' && this.lastMode === 'sea') { this.near = 1; this.say('vo_ashore', { prio: 3 }); }
    this.lastMode = this.mode;
    if (this.mode === 'opening') want.amb_cabin = 0.55;
    else if (this.mode === 'ashore') {
      want.amb_jungle = 0.55; want.amb_surf = 0.3; want.amb_lap = 0.25;
      if (s.raid) want.amb_raid = 0.4 * s.raid;
    } else if (s.me) { this.atSea(s, want); this.fightsFrame(s, want); }

    for (const b of BEDS) a.bed(b, want[b]);
    a.update(dt);
  }

  atSea(s, want) {
    const a = this.audio, dt = s.dt, me = s.me, v = s.view, T = this.timers;
    // how near our ship is to where we're listening (it isn't, in the free camera)
    const dOwn = Math.hypot(me.x - s.cam.x, me.y - s.cam.y), near = this.near = 1 / (1 + (dOwn / 260) ** 2);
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
      if (p.port >= 700 && port < 700) this.say('vo_port', { prio: 2, cool: 120 });   // a harbour comes in sight
      if (me.sail > p.sail) { this.say('vo_sails_up', { chance: 0.6, cool: 8 }); a.play('sails_set', { ...at, range: 300, vol: 0.85, voices: 2, delay: 0.5 }); }
      else if (me.sail < p.sail) { this.say('vo_sails_down', { chance: 0.6, cool: 8 }); a.play('sails_furl', { ...at, range: 300, vol: 0.85, voices: 2, delay: 0.5 }); }
      if (me.anchored && !p.anchored) { if (!me.club) this.say('vo_anchor_drop', { chance: 0.8, cool: 8 }); a.play('anchor_drop', { ...at, range: 300, voices: 2, delay: me.club ? 0 : 0.6 }); }
      else if (!me.anchored && p.anchored && !p.club && lost === p.lost) { a.play('anchor_weigh', { ...at, range: 300, vol: 0.9, voices: 1 }); this.say('vo_anchor_weigh', { chance: 0.8, cool: 10 }); }
      if (me.fire > 0 && !(p.fire > 0)) { a.play('fire_start', { ...at, range: 300, voices: 2 }); this.say('vo_fire_aboard', { prio: 2, cool: 15, delay: 0.5 }); }
      if (me.cargo > p.cargo + 0.5 && !s.profile?.atPort && !s.profile?.atBase) a.play('crates', { ...at, range: 300, voices: 2 });
      // cargo going over the side: a splash astern every second or so while they heave
      T.dump -= dt;
      if (me.jettison && T.dump <= 0) { a.play('splash', { ...at, range: 300, vol: 0.6, voices: 2 }); a.play('crates', { ...at, range: 300, vol: 0.5, voices: 2 }); T.dump = 1.2; }
      // the yards come round: a tack or a gybe
      T.tack -= dt;
      const side = Math.sign(v.brace) || p.side;
      if (side !== p.side && set > 0.3 && T.tack <= 0) { a.play('tack', { ...at, range: 300, vol: 0.8, voices: 1 }); this.say('vo_tack', { chance: 0.5, cool: 25 }); T.tack = 4; }
      p.side = side;
      // grinding along a shore or a cay
      T.grind -= dt;
      const r = me.info.beam * 0.8 + 2;
      const aground = me.speed > 3 && (s.chart.dist(me.x, me.y) < r || s.cays.some((c) => Math.hypot(c.x - me.x, c.y - me.y) < c.r + r));
      if (aground && T.grind <= 0) { a.play('grind', { ...at, range: 300, voices: 1 }); this.say('vo_aground', { prio: 2, cool: 20 }); T.grind = 2.5; }
    }
    if (s.profile && this.gold !== undefined && s.profile.gold > this.gold) this.ui('coins');
    this.gold = s.profile?.gold;
    this.prev = {
      id: me.id, sail: me.sail, anchored: me.anchored, club: me.club, fire: me.fire, cargo: me.cargo, lost, water: me.water, port,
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
