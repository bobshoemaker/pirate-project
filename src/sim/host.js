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
      let profile = token && this.store.load(token);
      if (!profile) { token = this.store.token(); profile = {}; }
      if (typeof msg.name === 'string' && msg.name.trim() && !profile.name) profile.name = msg.name;
      session.token = token;
      const at = msg.at && Number.isFinite(msg.at.x) && Number.isFinite(msg.at.y) ? { x: msg.at.x, y: msg.at.y } : null;
      session.player = w.join(profile, { region: typeof msg.region === 'string' ? msg.region : null, at });
      if (typeof msg.name === 'string' && msg.name.trim()) w.command(session.player.id, { c: 'name', name: msg.name });
      if (msg.origin) w.command(session.player.id, { c: 'origin', origin: msg.origin, voice: msg.voice });
      this.store.save(token, session.player.profile);
      session.send(JSON.stringify({
        t: 'welcome', token, player: session.player.id, ship: session.player.ship.id, time: w.t, dt: DT, windShift: w.windShift || 0,
        ports: w.portList(), bases: w.baseList(), voyage: w.voyageInfo?.() || null, routes: w.routeList(),
      }));
      return;
    }
    if (!session.player) return;
    if (msg.t === 'in' && Array.isArray(msg.list)) for (const inp of msg.list.slice(0, 60)) w.input(session.player.id, inp);
    else if (msg.t === 'cmd') { w.command(session.player.id, msg); this.world.checkpoint(session.player); this.store.save(session.token, session.player.profile); }
  }

  close(session) {
    if (!this.sessions.has(session)) return;
    this.sessions.delete(session);
    if (session.player) {
      this.world.leave(session.player.id);
      this.world.checkpoint(session.player); this.store.save(session.token, session.player.profile);
    }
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
      const ships = w.shipsNear(s.x, s.y, VIEW).filter((o) => !o.gone || o === s);
      if (!ships.includes(s)) ships.push(s);
      const crates = w.cratesNear(s.x, s.y, VIEW);
      // names of the ships they haven't seen before, or that have changed
      const info = [];
      for (const o of ships) {
        const ver = o.infoVer || 0;
        if (se.known.get(o.id) !== ver) { se.known.set(o.id, ver); info.push([o.id, o.name, o.owner ? 1 : 0]); }
      }
      if (se.known.size > 400) for (const id of se.known.keys()) if (!w.ships.has(id)) se.known.delete(id);
      se.send(encodeSnapshot(w.t, ships, crates));
      se.send(JSON.stringify({ t: 's', me: w.me(p), ev: se.outbox, info }));
      se.outbox = [];
    }
  }

  /** Save every connected captain's profile. */
  saveAll() {
    for (const se of this.sessions) if (se.player) { this.world.checkpoint(se.player); this.store.save(se.token, se.player.profile); }
  }
}
