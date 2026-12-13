/**
 * A landing party ashore, as everyone in sight sees it: the boats pulled in
 * from the ship to the beach, the party charging up it, cutlass fights and
 * musket fire among the houses (or under a fort's broken walls), villagers
 * running, and the boats going back out with the plunder or without it.
 *
 * Only the browser sees this. The server says when a site has a party ashore
 * (site.raider), when that ends and how (site.raidEnd: carried, driven, back),
 * and when men of the party fall ('skirmish'); the fight is staged around that
 * and paced so the last defender goes down as the place is carried.
 *
 * A party sent ashore in peace (site.visitor: to look about a village or a
 * town, src/sim/settlements.js) comes in the same boats, but walks up among
 * the houses and back, and the people there go about their business.
 *
 * The boats are voxel stacks drawn among the ships (src/client/rowboat.js), with
 * their crews at the oars. The people ashore are little pixel figures on a
 * see-through canvas over the game's, on its art-pixel grid; the smoke and the
 * boats' wakes go into the game's own effects (src/client/fx.js).
 */
import { foam, air, rand } from './fx.js';
import { buildRowboat, FRAMES } from './rowboat.js';

const ROW = 30;                 // art px a second, a boat under oars
const RUN = 16;                 // art px a second, a man running on sand
const SKIN = ['#c98d5a', '#a8693e', '#7a4a2a', '#e0b088'];
const SHIRT = ['#e9e2cf', '#b23a2e', '#3d5a8a', '#d9c9a0', '#6a7b3c'];
const SCARF = ['#b23a2e', '#1e1e24', '#c9a23a', '#3d5a8a'];
const LEGS = '#3a2c22';

const lerp = (a, b, t) => a + (b - a) * t;
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const settled = (q) => q.kind === 'village' || q.kind === 'town';

export class Raids {
  /**
   * o: { chart, audio (src/client/audio.js), homes(q) -> [[x, y]] where a site's houses stand,
   *      texture(image, meta, normals) and dropTexture(tex): the renderer's, for the boats,
   *      coast(x, y) -> the coast as drawn, negative ashore (src/client/coast.js),
   *      camAngle() -> which way the camera is turned }
   */
  constructor(o) {
    this.chart = o.chart; this.audio = o.audio; this.homes = o.homes;
    this.ground = o.ground || (() => 0);
    this.coast = o.coast || ((x, y) => o.chart.dist(x, y));
    this.camAngle = o.camAngle || (() => 0);
    this.texture = o.texture; this.dropTexture = o.dropTexture;
    this.list = new Map();       // site id -> the fight there
    this.sparks = [];
    this.boatTex = new Map();    // what a boat looks like (her crew, her oars, her plunder) -> its stack texture
  }

  /** A site's state came from the server (or the voyage began): start, or end, the fight there. */
  site(q, views) {
    const r = this.list.get(q.id), peaceful = !q.raider && !!q.visitor;
    if ((q.raider || q.visitor) && (!r || r.over || (r.peaceful && !peaceful))) this.list.set(q.id, this.start(q, views, peaceful));
    else if (!q.raider && !q.visitor && r && !r.over) this.end(r, r.peaceful ? 'back' : q.raidEnd || 'back');
  }

  /** Men of the party at this site fell. */
  skirmish(id, n) {
    const r = this.list.get(id);
    if (!r) return;
    const live = r.pirates.filter((m) => m.state !== 'dead' && m.state !== 'boat' && m.state !== 'aboard');
    // the ones in the thick of it first; the party is a share of her crew, so at least half of it stays on its feet
    live.sort((a, b) => (b.state === 'fight') - (a.state === 'fight'));
    for (let i = 0; i < n && live.length > r.pirates.length / 2; i++) this.fall(r, live.shift());
  }

  /** How far the server has the storm of this site, 0..1, when we know it (our own party's): the fight keeps step with it. */
  progress(id, f) { const r = this.list.get(id); if (r) r.progress = f; }

  /** Is a fight going on within earshot of (x, y)? Its loudness, 0..1. */
  near(x, y) {
    let best = 0;
    for (const r of this.list.values()) {
      if ((r.phase === 'row' && !r.over) || r.peaceful) continue;
      const d = Math.hypot(r.beach[0] - x, r.beach[1] - y);
      best = Math.max(best, 1 / (1 + (d / 420) ** 2));
    }
    return best;
  }

  // -------------------------------------------------------------------------
  start(q, views, peaceful = false) {
    const coast = this.coast;
    const ship = views.get(peaceful ? q.visitor : q.raider);
    const sx = ship ? ship.x : q.x, sy = ship ? ship.y : q.y;
    const { bx, by, wx, wy, ux, uy } = this.landing(q, sx, sy);
    const px = -uy, py = ux;                                        // along the shore
    const r = {
      q, ship: peaceful ? q.visitor : q.raider, peaceful, phase: 'row', t: 0, fightT: 0, total: q.storm || 30, over: false, how: null,
      beach: [bx, by], inland: [-ux, -uy], shore: [px, py], pirates: [], defenders: [], fleeing: [], boats: [],
      clashAt: 0, criedAt: 0, smokeAt: 0, burning: [],
    };
    // two boats of four, from her side towards the beach
    for (const side of [-1, 1]) {
      // each boat runs in to her own spot, still just afloat, her bow on the sand
      let to = [wx + px * side * 13, wy + py * side * 13];
      let ashore = false;
      for (let s = -30; s < 80; s += 1) {
        const x = bx + px * side * 13 + ux * s, y = by + py * side * 13 + uy * s, h = coast(x, y);
        if (h < 0) ashore = true;
        else if (h > 2 && ashore) { to = [x, y]; break; }
      }
      const off = [px * side * 12 - ux * 4, py * side * 12 - uy * 4];   // where she lies off the ship's side
      const from = [sx + off[0], sy + off[1]];
      const boat = { x: from[0], y: from[1], from, to, off, heading: Math.atan2(to[1] - from[1], to[0] - from[0]), state: 'out', oar: Math.random() * 6, men: [] };
      for (let i = 0; i < (peaceful ? 3 : 4); i++) {
        const m = this.man('pirate', peaceful);
        m.state = 'boat'; m.boat = boat; m.seat = i;
        m.gunner = i === 3;                                        // one in four carries a musket and keeps his distance
        boat.men.push(m); r.pirates.push(m);
      }
      r.boats.push(boat);
    }
    // who stands against them: armed villagers among the houses, or what's left of a garrison
    // (in peace: the people of the place, going about their business)
    const homes = settled(q) ? (this.homes(q) || [[q.fx, q.fy]]) : null;
    const nDef = q.kind === 'town' ? 7 : q.kind === 'village' ? 5 : q.kind === 'castle' ? 7 : q.kind === 'fort' ? 6 : 4;
    for (let i = 0; i < nDef; i++) {
      const [hx, hy] = homes ? homes[i % homes.length] : [q.fx + rand(-0.4, 0.4) * q.radius, q.fy + rand(-0.4, 0.4) * q.radius];
      const m = this.man(settled(q) ? 'villager' : 'soldier', peaceful);
      m.x = hx + rand(-6, 6) - ux * 4; m.y = hy + rand(-6, 6) - uy * 4;
      m.home = [m.x, m.y];
      m.gunner = !peaceful && (!settled(q) || i % 2 === 0);
      m.shootAt = rand(1, 4);
      r.defenders.push(m);
    }
    if (homes && !peaceful) {
      // the rest of the village runs for it
      for (let i = 0; i < 4; i++) {
        const [hx, hy] = homes[(i + 1) % homes.length];
        const m = this.man('villager', true);
        m.x = hx + rand(-4, 4); m.y = hy + rand(-4, 4); m.state = 'hide';
        r.fleeing.push(m);
      }
    }
    this.audio.play('oars', { x: sx, y: sy, range: 220, vol: 0.8, voices: 2 });
    return r;
  }

  /**
   * Where to land: a beach near the houses (or the fort) that faces the camera,
   * so it is drawn in front of the land behind it and not hidden by its cliffs,
   * and that the boats can reach from the ship (at sx, sy) over open water.
   * Returns the last of the sand (bx, by), the water off it (wx, wy) and the
   * way out to sea (ux, uy).
   */
  landing(q, sx, sy) {
    const coast = this.coast, far = q.radius * 2.5 + 90;
    const ca = Math.cos(this.camAngle()), sa = Math.sin(this.camAngle());   // screen-down, in the world: (-sa, ca)
    let best = null;
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2, cx = Math.cos(a), cy = Math.sin(a);
      let bx = null, by = null, wx = null, wy = null;
      for (let s = 0; s < far; s += 2) {
        const x = q.fx + cx * s, y = q.fy + cy * s, h = coast(x, y);
        if (h < -3) { bx = x; by = y; }
        else if (h > 4 && bx !== null) { wx = x; wy = y; break; }
      }
      if (wx === null) continue;
      // the way out to sea, square to the coast there
      let ux = coast(wx + 2, wy) - coast(wx - 2, wy), uy = coast(wx, wy + 2) - coast(wx, wy - 2);
      const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
      // the boats row straight in: land in the way rules it out
      const d = Math.hypot(wx - sx, wy - sy);
      let blocked = 0;
      for (let s = 6; s < d - 6; s += 4) if (coast(sx + (wx - sx) * s / d, sy + (wy - sy) * s / d) < 0) blocked++;
      // a shore with the sea on the camera's side of it (screen-down) is the one in view
      const facing = -ux * sa + uy * ca;
      const score = d + 0.6 * Math.hypot(bx - q.fx, by - q.fy) - facing * 80 + (facing < 0.2 ? 400 : 0) + blocked * 300;
      if (!best || score < best.score) best = { score, bx, by, wx, wy, ux, uy };
    }
    if (best) return best;
    // nothing found (a site out of the way of any coast): straight from the houses to the anchorage
    const dx = q.x - q.fx, dy = q.y - q.fy, d = Math.hypot(dx, dy) || 1;
    return { bx: q.fx, by: q.fy, wx: q.x, wy: q.y, ux: dx / d, uy: dy / d };
  }

  man(kind, unarmed = false) {
    return {
      kind, unarmed, x: 0, y: 0, state: 'idle', target: null, face: 1, step: Math.random() * 10, swing: rand(0, 0.5), pose: 0,
      flash: 0, gunner: false, reload: rand(2, 4), shootAt: 0, loot: false, dead: 0,
      skin: pick(SKIN), shirt: kind === 'soldier' ? '#b23a2e' : pick(SHIRT), scarf: pick(SCARF),
    };
  }

  end(r, how) {
    r.over = true; r.how = how;
    for (const m of r.pirates) {
      if (m.state === 'dead' || m.state === 'boat') continue;
      m.state = 'back'; m.target = null; m.loot = how === 'carried' && Math.random() < 0.7;
    }
    if (how === 'carried' && !r.peaceful) {
      for (const m of r.defenders) if (m.state !== 'dead') { m.state = 'flee'; m.fleeT = 0; }
      this.audio.play('cheer', { x: r.beach[0], y: r.beach[1], range: 300, vol: 0.9, voices: 2 });
    }
    // boats still on their way in simply turn about with everyone aboard
    for (const b of r.boats) if (b.state === 'out') b.state = 'home';
  }

  fall(r, m) {
    m.state = 'dead'; m.dead = 0; m.target = null;
    if (performance.now() - r.criedAt > 500) {
      r.criedAt = performance.now();
      this.audio.play('fall_cry', { x: m.x, y: m.y, range: 160, vol: 0.55, voices: 2 });
    }
  }

  // -------------------------------------------------------------------------
  /** Once a frame. views: the ships in sight, to row back to. */
  update(dt, views) {
    for (const [id, r] of this.list) {
      r.t += dt;
      this.boats(r, dt, views);
      if (r.phase === 'fight') r.fightT += dt;
      for (const m of r.pirates) this.pirate(r, m, dt);
      for (const m of r.defenders) this.defender(r, m, dt);
      for (const m of r.fleeing) this.flee(r, m, dt);
      this.pace(r);
      this.smoke(r, dt);
      // done once the boats are back aboard
      if (r.over && r.boats.every((b) => b.state === 'aboard')) this.list.delete(id);
      else if (r.t > r.total + 120) this.list.delete(id);           // in case the word that it ended never came
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.age += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; s.vz -= 60 * dt;
      if (s.age > s.life) this.sparks.splice(i, 1);
    }
  }

  boats(r, dt, views) {
    for (const b of r.boats) {
      if (b.state === 'aboard') continue;
      if (b.state === 'out' || b.state === 'home') {
        let to = b.to;
        if (b.state === 'home') {
          const v = views.get(r.ship);
          to = v ? [v.x + b.off[0], v.y + b.off[1]] : b.from;      // back to her own place alongside
        }
        const dx = to[0] - b.x, dy = to[1] - b.y, d = Math.hypot(dx, dy);
        b.heading = Math.atan2(dy, dx);
        const was = this.oarFrame(b);
        b.oar += dt * 7;
        if (this.oarFrame(b) === 0 && was !== 0) this.splash(b);
        if (d < (b.state === 'home' ? 3 : 1.5)) {
          if (b.state === 'out') this.beached(r, b);
          else b.state = 'aboard';
          continue;
        }
        const s = Math.min(d, ROW * dt);
        b.x += dx / d * s; b.y += dy / d * s;
        // a little wake
        if (Math.random() < dt * 8) foam.push({ x: b.x - Math.cos(b.heading) * 4, y: b.y - Math.sin(b.heading) * 4, vx: 0, vy: 0, r0: 0.8, r1: 2.4, life: 1.6, age: 0, k: 0.35, drag: 1 });
      } else if (b.state === 'beach' && r.over) {
        // everyone left alive who came in her is back aboard: shove off
        const ashore = b.men.filter((m) => m.state !== 'dead' && m.state !== 'boat');
        if (!ashore.length || r.t - r.endWait > 12) {
          for (const m of ashore) { m.state = 'boat'; }
          b.state = 'home';
          b.men = b.men.filter((m) => m.state === 'boat');
          this.audio.play('oars', { x: b.x, y: b.y, range: 220, vol: 0.7, voices: 2 });
        }
      }
    }
    if (r.over && r.endWait === undefined) r.endWait = r.t;
  }

  /** Where her oars are in their stroke: 0..FRAMES-1. */
  oarFrame(b) { return Math.floor(b.oar / (Math.PI * 2) * FRAMES) % FRAMES; }

  /** The blades go in: a little white water either side of her. */
  splash(b) {
    const fx = Math.cos(b.heading), fy = Math.sin(b.heading);
    for (const m of b.men) {
      if (m.state !== 'boat') continue;
      const out = m.seat % 2 ? -1 : 1, al = m.seat < 2 ? 1.5 : -3.5;
      // seats 0 and 2 pull on her port side, to her left: (fy, -fx) with x east and y south
      const x = b.x + fx * al + fy * out * 6.8, y = b.y + fy * al - fx * out * 6.8;
      foam.push({ x, y, vx: 0, vy: 0, r0: 0.5, r1: 1.6, life: 0.9, age: 0, k: 0.45, drag: 1 });
    }
  }

  /**
   * The boats as stacks for the renderer, drawn among the ships. Each look is
   * built once and kept; the oldest go when there are too many.
   */
  stacks(time) {
    const out = [];
    for (const r of this.list.values()) {
      for (const b of r.boats) {
        if (b.state === 'aboard') continue;
        const rowing = b.state === 'out' || b.state === 'home';
        const seats = [null, null, null, null];
        let chests = 0;
        for (const m of b.men) if (m.state === 'boat') { seats[m.seat] = m; if (m.loot) chests++; }
        const frame = rowing && seats.some(Boolean) ? this.oarFrame(b) : -1;
        const key = frame + '|' + chests + '|' + seats.map((m) => (m ? m.shirt + m.skin + m.scarf : '-')).join();
        let tex = this.boatTex.get(key);
        if (tex) { this.boatTex.delete(key); this.boatTex.set(key, tex); }       // the latest used, last
        else {
          const { image, normals, meta } = buildRowboat(seats, frame, chests);
          tex = this.texture(image, meta, normals);
          this.boatTex.set(key, tex);
          if (this.boatTex.size > 64) {
            const [old, t] = this.boatTex.entries().next().value;
            this.boatTex.delete(old);
            this.dropTexture(t);
          }
        }
        const sway = Math.sin(time * 2.1 + b.oar * 0.3 + b.from[0]);
        out.push({
          tex, x: b.x, y: b.y, heading: b.heading, ao: 3, shallows: false,
          foamRing: rowing ? 0.25 : 0, roll: rowing ? sway * 0.05 : 0, pitch: rowing ? Math.cos(time * 3.3 + b.from[1]) * 0.03 : 0,
        });
      }
    }
    return out;
  }

  /** A boat runs up the beach: her men jump out and go at them. */
  beached(r, b) {
    b.state = 'beach';
    if (r.over) { b.state = 'home'; return; }                        // called back before she touched
    const [px, py] = r.shore;
    b.men.forEach((m, i) => {
      m.state = 'run';
      m.x = b.x + r.inland[0] * 5 + px * (i - 1.5) * 3; m.y = b.y + r.inland[1] * 5 + py * (i - 1.5) * 3;
    });
    if (r.phase === 'row' && r.peaceful) {
      r.phase = 'visit';
      this.audio.play('boat_beach', { x: b.x, y: b.y, range: 200, vol: 0.7, voices: 2 });
    } else if (r.phase === 'row') {
      r.phase = 'fight';
      this.audio.play('boat_beach', { x: b.x, y: b.y, range: 200, vol: 0.8, voices: 2 });
      this.audio.play('battle_cry', { x: b.x, y: b.y, range: 260, vol: 0.9, voices: 1, delay: 0.3 });
      if (r.fleeing.length) this.audio.play('villagers_flee', { x: r.q.fx, y: r.q.fy, range: 240, vol: 0.7, voices: 1, delay: 1 });
      for (const m of r.fleeing) { m.state = 'flee'; m.fleeT = 0; }
    }
  }

  /** Bring the defenders down as the place is carried: all of them by the time the server says it's taken. */
  pace(r) {
    if (r.phase !== 'fight' || r.over) return;
    // by the server's word for our own party; else as long as a storm takes, less the few seconds of the row in
    const f = r.progress ?? r.fightT / Math.max(4, r.total - 5);
    const due = Math.floor(r.defenders.length * Math.min(1, f) * 0.95);
    const down = r.defenders.filter((m) => m.state === 'dead').length;
    if (down >= due) return;
    // one who is fighting goes down, or failing that the nearest to the party
    const live = r.defenders.filter((m) => m.state !== 'dead');
    const victim = live.find((m) => m.state === 'fight') || live.sort((a, b) => this.closest(r, a).d - this.closest(r, b).d)[0];
    if (victim) this.fall(r, victim);
  }

  closest(r, m, list = r.pirates, want = (o) => o.state !== 'dead' && o.state !== 'boat' && o.state !== 'aboard' && o.state !== 'back') {
    let best = null, bd = Infinity;
    for (const o of list) {
      if (!want(o)) continue;
      const d = Math.hypot(o.x - m.x, o.y - m.y);
      if (d < bd) { bd = d; best = o; }
    }
    return { o: best, d: bd };
  }

  move(m, tx, ty, speed, dt) {
    const dx = tx - m.x, dy = ty - m.y, d = Math.hypot(dx, dy);
    if (d < 0.5) return true;
    const s = Math.min(d, speed * dt);
    m.x += dx / d * s; m.y += dy / d * s;
    m.step += dt * speed * 0.6;
    m.face = dx >= 0 ? 1 : -1;
    return false;
  }

  pirate(r, m, dt) {
    m.flash = Math.max(0, m.flash - dt);
    if (m.state === 'dead') { m.dead += dt; return; }
    if (m.state === 'boat' || m.state === 'aboard') return;
    if (m.state === 'back') {
      const b = m.boat;
      if (this.move(m, b.x + r.inland[0] * 3, b.y + r.inland[1] * 3, RUN * 1.1, dt)) m.state = 'boat';
      return;
    }
    // in peace: a stroll up among the houses, stopping now and then to talk
    if (r.peaceful) { this.stroll(r, m, dt, RUN * 0.45); return; }
    // a foe: the one he is on, or the nearest still standing
    if (!m.target || m.target.state === 'dead') {
      m.target = this.closest(r, m, r.defenders, (o) => o.state !== 'dead' && o.state !== 'flee').o;
      if (!m.target) {
        // nobody left to fight: through the houses for what can be carried
        m.state = 'run';
        const [hx, hy] = m.loiter ||= [r.q.fx + rand(-12, 12), r.q.fy + rand(-12, 12)];
        if (this.move(m, hx, hy, RUN * 0.5, dt)) m.loiter = null;
        return;
      }
    }
    const t = m.target, d = Math.hypot(t.x - m.x, t.y - m.y);
    if (m.gunner && d < 34 && d > 10) this.shoot(r, m, t, dt);
    else if (d > 3.2) { m.state = 'run'; this.move(m, t.x - (t.x > m.x ? 3 : -3), t.y, RUN, dt); }
    else this.melee(r, m, t, dt);
  }

  defender(r, m, dt) {
    m.flash = Math.max(0, m.flash - dt);
    if (m.state === 'dead') { m.dead += dt; return; }
    if (m.state === 'flee') { this.flee(r, m, dt); return; }
    if (r.peaceful) { this.stroll(r, m, dt, RUN * 0.3); return; }
    if (r.phase === 'row') {
      // they've seen the boats: muskets for those who have them, at the water's edge
      if (m.gunner && r.t > 2) this.volleyAtBoats(r, m, dt);
      return;
    }
    const { o, d } = this.closest(r, m);
    if (!o) return;
    if (m.gunner && d > 7) this.shoot(r, m, o, dt);
    else if (d > 3.2) this.move(m, o.x, o.y, RUN * 0.8, dt);
    else this.melee(r, m, o, dt);
  }

  volleyAtBoats(r, m, dt) {
    const b = r.boats[0];
    m.face = b.x > m.x ? 1 : -1;
    if ((m.shootAt -= dt) > 0) return;
    m.shootAt = rand(2.5, 4.5);
    this.fire(m, b.x, b.y);
  }

  shoot(r, m, t, dt) {
    m.state = 'shoot';
    m.face = t.x >= m.x ? 1 : -1;
    if ((m.reload -= dt) > 0) return;
    m.reload = rand(2.6, 4.2);
    this.fire(m, t.x, t.y);
  }

  /** A musket goes off: a flash, a puff of smoke drifting off, the crack. */
  fire(m, tx, ty) {
    m.flash = 0.08;
    const a = Math.atan2(ty - m.y, tx - m.x);
    for (let i = 0; i < 3; i++) {
      air.push({
        x: m.x + Math.cos(a) * 4, y: m.y + Math.sin(a) * 4, z: 3 + rand(0, 1),
        vx: Math.cos(a) * rand(6, 14) + rand(-2, 2), vy: Math.sin(a) * rand(6, 14) + rand(-2, 2), vz: rand(1, 4),
        r0: rand(0.8, 1.2), r1: rand(2, 3.2), life: rand(0.9, 1.5), age: 0, g: 0, drag: 2.2, smoke: true,
      });
    }
    this.audio.play('musket_shot', { x: m.x, y: m.y, range: 200, vol: 0.75, voices: 5, spread: 0.08 });
  }

  melee(r, m, t, dt) {
    m.state = 'fight'; m.face = t.x >= m.x ? 1 : -1;
    if (t.state !== 'fight' && t.state !== 'dead' && t.kind !== 'pirate') { t.state = 'fight'; t.target = m; }
    if ((m.swing -= dt) > 0) return;
    m.swing = rand(0.35, 0.75);
    m.pose = 1 - m.pose;
    // steel on steel: a few sparks between them, and the clang (not every stroke, or it's a din)
    const cx = (m.x + t.x) / 2, cy = (m.y + t.y) / 2;
    for (let i = 0; i < 3; i++) this.sparks.push({ x: cx, y: cy, z: 3, vx: rand(-14, 14), vy: rand(-6, 6), vz: rand(10, 24), age: 0, life: rand(0.15, 0.3) });
    const now = performance.now();
    if (now - r.clashAt > 260) {
      r.clashAt = now;
      this.audio.play(Math.random() < 0.15 ? 'sword_fight' : 'sword_clash', { x: cx, y: cy, range: 170, vol: 0.6, voices: 4, spread: 0.1 });
    }
  }

  /** Walk from house to house, and stand a while at each. */
  stroll(r, m, dt, speed) {
    if (m.wait > 0) { m.wait -= dt; m.state = 'idle'; return; }
    const homes = this.homes(r.q) || [[r.q.fx, r.q.fy]];
    m.goal ||= (() => { const [hx, hy] = pick(homes); return [hx + rand(-7, 7) - r.inland[0] * 5, hy + rand(-7, 7) - r.inland[1] * 5]; })();
    m.state = 'run';
    if (this.move(m, m.goal[0], m.goal[1], speed, dt)) { m.goal = null; m.wait = rand(1.5, 4); }
  }

  flee(r, m, dt) {
    if (m.state === 'hide') return;
    m.fleeT = (m.fleeT || 0) + dt;
    const [ix, iy] = r.inland;
    m.fx ||= rand(-0.5, 0.5);
    this.move(m, m.x + (ix + r.shore[0] * m.fx) * 10, m.y + (iy + r.shore[1] * m.fx) * 10, RUN * 1.2, dt);
    if (m.fleeT > 5) m.state = 'gone';
  }

  /** Smoke going up from a house or two once the fight is on. */
  smoke(r, dt) {
    if (r.phase !== 'fight' || r.t - (r.smokeAt || 0) < 0.25) return;
    r.smokeAt = r.t;
    if (!r.burning.length) {
      const homes = settled(r.q) ? (this.homes(r.q) || []) : [[r.q.fx, r.q.fy]];
      r.burning = homes.slice(0, Math.min(2, homes.length)).map(([x, y]) => [x + rand(-3, 3), y + rand(-3, 3)]);
    }
    for (const [x, y] of r.burning) {
      if (Math.random() < 0.5) continue;
      air.push({ x: x + rand(-3, 3), y: y + rand(-3, 3), z: 9, vx: rand(-2, 2), vy: rand(-2, 2), vz: rand(5, 10), r0: rand(1.2, 2), r1: rand(3.5, 6), life: rand(1.6, 2.6), age: 0, g: 0, drag: 0.5, smoke: true });
    }
  }

  // -------------------------------------------------------------------------
  /**
   * Draw the people ashore (the boats are stacks: see stacks()). c: a 2D context
   * over the game canvas; at(x, y, z) -> the point on it in art px; k: its pixels to an art px.
   */
  draw(c, at, k) {
    for (const r of this.list.values()) {
      // back to front, so nearer men stand in front
      const men = [...r.defenders, ...r.fleeing, ...r.pirates].filter((m) => m.state !== 'boat' && m.state !== 'aboard' && m.state !== 'gone' && m.state !== 'hide');
      const placed = men.map((m) => ({ m, p: at(m.x, m.y, this.ground(m.x, m.y)) })).sort((a, b) => a.p[1] - b.p[1]);
      for (const { m, p } of placed) this.drawMan(c, p, k, m);
    }
    c.fillStyle = '#ffe9a0';
    for (const s of this.sparks) {
      const [x, y] = at(s.x, s.y, s.z);
      c.fillRect(Math.round(x) * k, Math.round(y) * k, k, k);
    }
  }

  /**
   * A man, about 3 art px wide and 6 tall, standing on (x, y): a pirate in his
   * scarf and shirt, a villager in a straw hat, a soldier in a red coat and black
   * hat. Running, his legs go; fighting, his cutlass swings; a musket shows as
   * a long brown line with a flash at its muzzle; fallen, he lies on the sand.
   */
  drawMan(c, p, k, m) {
    const X = Math.round(p[0]), Y = Math.round(p[1]);
    const px = (dx, dy, w, h, col) => { c.fillStyle = col; c.fillRect((X + dx) * k, (Y + dy) * k, w * k, h * k); };
    const f = m.face;
    // a shadow under him
    c.fillStyle = 'rgba(0, 0, 0, 0.28)'; c.fillRect((X - 1) * k, Y * k, 3 * k, k);
    if (m.state === 'dead') {
      const o = f > 0 ? 0 : -3;
      px(o, -1, 4, 1, m.shirt); px(o + (f > 0 ? 4 : -1), -1, 1, 1, m.skin); px(o - (f > 0 ? 1 : -4), -1, 1, 1, LEGS);
      return;
    }
    const moving = m.state === 'run' || m.state === 'back' || m.state === 'flee';
    const stride = moving && Math.floor(m.step) % 2 === 1;
    // legs
    if (stride) { px(-1, -2, 1, 2, LEGS); px(1, -2, 1, 2, LEGS); } else px(0, -2, 1, 2, m.kind === 'soldier' ? '#e9e2cf' : LEGS);
    // body
    px(-1, -4, 3, 2, m.shirt);
    if (m.kind === 'soldier') px(0, -4, 1, 2, '#e9e2cf');            // his cross-belt
    // head and hat
    px(0, -5, 1, 1, m.skin);
    if (m.kind === 'pirate') { px(0, -6, 1, 1, m.scarf); px(-f, -6, 1, 1, m.scarf); }   // a scarf, its tail behind him
    else if (m.kind === 'villager') px(-1, -6, 3, 1, '#d8c27a');
    else px(-1, -6, 3, 1, '#1e1e24');
    // what he carries
    if (m.loot) px(-1, -8, 3, 2, '#7a4a22');                           // a chest on his shoulders
    else if (m.gunner && (m.state === 'shoot' || m.state === 'idle')) {
      px(f > 0 ? 1 : -4, -4, 4, 1, '#5a3a22');
      if (m.flash > 0) px(f > 0 ? 5 : -5, -4, 1, 1, '#fff2b0');
    } else if (!m.unarmed && m.state === 'fight') {
      if (m.pose) px(f > 0 ? 1 : -2, -7, 1, 3, '#d9dde3');           // cutlass raised
      else px(f > 0 ? 2 : -4, -4, 3, 1, '#d9dde3');                   // cutlass thrust
    } else if (!m.unarmed && m.kind === 'pirate') px(f > 0 ? 2 : -2, -3, 1, 2, '#b8bcc4');   // at his side
  }
}
