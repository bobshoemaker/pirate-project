/**
 * Hosting a World for connected captains: runs it at a fixed rate, takes
 * their messages, and sends each one what they can see.
 *
 * The Node server (server/server.js) puts WebSockets in front of this; the
 * browser's offline mode (src/client/net.js) wires it straight to the game.
 * Either way a connection is just a `send` function and calls to `receive`.
 */
import { DT } from './ship.js';
import { encodeSnapshot, SEND_EVERY, VIEW, HEAR } from './protocol.js';
import { sees } from './sight.js';
import { SLACK as FOG_SLACK } from './weather.js';

/**
 * store: where profiles live between visits.
 *   load(token) -> profile or null
 *   save(token, profile)
 *   token() -> a fresh, unguessable token
 */
export class Host {
  constructor(world, store) {
    this.world = world;
    this.store = store;
    this.sessions = new Set();
    // captains whose connection dropped while the world holds their ship for them (a voyage: src/sim/voyage.js):
    // player id -> { player, token }. They come back with the same token (hello), or give it up (abandon).
    this.away = new Map();
    this.acc = 0;
    this.ticks = 0;
  }

  /** A new connection. send(data) takes a string (JSON) or an ArrayBuffer (a snapshot). */
  open(send) {
    const host = this;
    const session = {
      send, player: null, token: null, known: new Map(), outbox: [],
      receive(raw) { host.receive(session, raw); },
      close() { host.close(session); },
    };
    this.sessions.add(session);
    return session;
  }

  receive(session, raw) {
    if (!this.sessions.has(session)) return;
    let msg;
    try { msg = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(new TextDecoder().decode(raw)); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const w = this.world;
    if (msg.t === 'hello' && !session.player) {
      let token = typeof msg.token === 'string' && /^[0-9a-f]{32}$/.test(msg.token) ? msg.token : null;
      // Persist the live vessel before selecting the takeover profile.
      for (const other of this.sessions) if (other !== session && token && other.token === token) { other.send(JSON.stringify({ t: 'kicked' })); this.close(other); }
      // back from being away: aboard the ship her people kept for them, as she is
      const held = token && this.awayFor(token);
      if (held) {
        this.away.delete(held.player.id);
        session.token = token; session.player = held.player;
        w.back(held.player.id);
        this.store.save(token, held.player.profile);
        this.welcome(session);
        return;
      }
      let profile = token && this.store.load(token);
      if (!profile) { token = this.store.token(); profile = {}; }
      if (typeof msg.name === 'string' && msg.name.trim() && !profile.name) profile.name = msg.name;
      session.token = token;
      const at = msg.at && Number.isFinite(msg.at.x) && Number.isFinite(msg.at.y) ? { x: msg.at.x, y: msg.at.y } : null;
      session.player = w.join(profile, { region: typeof msg.region === 'string' ? msg.region : null, at });
      // the party they sail with on this voyage, as the server tells it (server/parties.js): its ships can't harm each other
      session.player.party = Number.isInteger(msg.party) ? msg.party : null;
      if (typeof msg.name === 'string' && msg.name.trim()) w.command(session.player.id, { c: 'name', name: msg.name });
      if (msg.origin) w.command(session.player.id, { c: 'origin', origin: msg.origin, voice: msg.voice });
      this.store.save(token, session.player.profile);
      this.welcome(session);
      return;
    }
    if (!session.player) return;
    if (msg.t === 'in' && Array.isArray(msg.list)) for (const inp of msg.list.slice(0, 60)) w.input(session.player.id, inp);
    else if (msg.t === 'cmd') { w.command(session.player.id, msg); this.world.checkpoint(session.player); this.store.save(session.token, session.player.profile); }
  }

  welcome(session) {
    const w = this.world, p = session.player;
    session.known.clear();
    session.send(JSON.stringify({
      t: 'welcome', token: session.token, player: p.id, ship: p.ship.id, time: w.t, dt: DT, windShift: w.windShift || 0,
      ports: w.portList(), bases: w.baseList(), voyage: w.voyageInfo?.() || null, routes: w.routeList(),
    }));
  }

  /**
   * A connection gone. Where the world can hold the captain's ship for them (on a voyage, still at sea), it does,
   * and they are away; otherwise they leave.
   */
  close(session) {
    if (!this.sessions.has(session)) return;
    this.sessions.delete(session);
    const p = session.player;
    if (!p) return;
    if (this.world.away?.(p.id)) this.away.set(p.id, { player: p, token: session.token });
    else this.world.leave(p.id);
    this.world.checkpoint(p); this.store.save(session.token, p.profile);
  }

  /** The captain with this token who is away, if there is one: { player, token }. */
  awayFor(token) {
    for (const a of this.away.values()) if (a.token === token) return a;
    return null;
  }

  /** A captain away gives their ship up from ashore: she goes down, and the voyage is over for them. */
  abandon(token) {
    const a = this.awayFor(token);
    if (!a) return false;
    this.away.delete(a.player.id);
    this.world.abandon(a.player.id);
    this.store.save(token, a.player.profile);
    return true;
  }

  /** Run the world on by `seconds` of real time, a fixed step at a time. */
  advance(seconds) {
    this.acc = Math.min(this.acc + seconds, DT * 10);    // after a long stall, don't try to catch it all up
    while (this.acc >= DT) {
      this.acc -= DT;
      this.world.tick();
      this.route(this.world.drain());
      if (++this.ticks % SEND_EVERY === 0) this.broadcast();
    }
  }

  /** Sort each event to the captains it concerns. */
  route(events) {
    for (const ev of events) {
      // a voyage over for a captain who is away: banked to their name, and they are let go
      if (ev.t === 'voyageEnd') {
        const a = this.away.get(ev.to);
        if (a) { this.away.delete(ev.to); this.store.save(a.token, a.player.profile); this.world.leave(a.player.id); continue; }
      }
      if (ev.t === 'info') { const s = this.world.ships.get(ev.ship); if (s) s.infoVer = (s.infoVer || 0) + 1; continue; }
      for (const se of this.sessions) {
        const p = se.player;
        if (!p) continue;
        if (ev.to !== undefined) {
          if (ev.to !== p.id) continue;
          se.outbox.push(ev);
          if (ev.t === 'voyageEnd') this.store.save(se.token, p.profile);    // a voyage's haul is banked at once
          continue;
        }
        if (ev.all || (Math.abs(ev.x - p.ship.x) < HEAR && Math.abs(ev.y - p.ship.y) < HEAR)) se.outbox.push(ev);
      }
    }
  }

  broadcast() {
    const w = this.world;
    for (const se of this.sessions) {
      const p = se.player;
      if (!p) continue;
      const s = p.ship;
      // only what she can see: land hides ships and cargo behind it (src/sim/sight.js); her own prizes she always knows of
      // ...and in fog (src/sim/weather.js) only what is close; one already in sight is kept a little further, so she doesn't flicker
      const seen = se.seen ||= new Set(), now = new Set(), range = Math.min(VIEW, w.sightRange?.() ?? VIEW);
      const within = (o, r) => Math.hypot(o.x - s.x, o.y - s.y) <= r;
      const ships = w.shipsNear(s.x, s.y, VIEW).filter((o) => o === s || (!o.gone && (o.prizeOf === p.id
        || (within(o, range + (seen.has(o.id) ? FOG_SLACK : 0)) && sees(w.chart, s.x, s.y, o.x, o.y, seen.has(o.id))))));
      if (!ships.includes(s)) ships.push(s);
      for (const o of ships) now.add(o.id);
      se.seen = now;
      const crates = w.cratesNear(s.x, s.y, VIEW).filter((c) => within(c, range) && sees(w.chart, s.x, s.y, c.x, c.y));
      // names of the ships they haven't seen before, or that have changed
      const info = [];
      for (const o of ships) {
        const ver = o.infoVer || 0;
        if (se.known.get(o.id) !== ver) { se.known.set(o.id, ver); info.push([o.id, o.name, o.owner ? 1 : 0, o.bounty || 0, o.title || '']); }
      }
      if (se.known.size > 400) for (const id of se.known.keys()) if (!w.ships.has(id)) se.known.delete(id);
      se.send(encodeSnapshot(w.t, ships, crates));
      // powder kegs afloat in sight (World.dropKeg): where, whether armed, and how long their fuses have left
      const kegs = [];
      for (const g of w.kegs?.values() || []) if (within(g, range) && sees(w.chart, s.x, s.y, g.x, g.y)) kegs.push([g.id, Math.round(g.x * 10) / 10, Math.round(g.y * 10) / 10, w.t >= g.armAt ? 1 : 0, Math.round((g.endAt - w.t) * 10) / 10]);
      // the seconds left on the stores at work on the other ships in sight, for the rings round their status icons (src/client/status.js)
      const fx = [];
      const r1 = (v) => Math.round((v || 0) * 10) / 10;
      for (const o of ships) if (o !== s && (o.smokeLeft > 0 || o.grogLeft > 0 || o.tallowLeft > 0 || o.douseLeft > 0 || o.boostLeft > 0)) fx.push([o.id, r1(o.smokeLeft), r1(o.grogLeft), r1(o.tallowLeft), r1(o.douseLeft), r1(o.boostLeft)]);
      se.send(JSON.stringify({ t: 's', me: w.me(p), ev: se.outbox, info, ...(kegs.length ? { kegs } : {}), ...(fx.length ? { fx } : {}) }));
      se.outbox = [];
    }
  }

  /** Save every connected captain's profile. */
  saveAll() {
    for (const se of this.sessions) if (se.player) { this.world.checkpoint(se.player); this.store.save(se.token, se.player.profile); }
    for (const a of this.away.values()) { this.world.checkpoint(a.player); this.store.save(a.token, a.player.profile); }
  }
}
