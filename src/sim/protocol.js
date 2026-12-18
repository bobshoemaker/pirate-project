/**
 * What goes over the wire.
 *
 * Client to server (JSON):
 *   { t: 'hello', token, name }         join, or rejoin with a saved token
 *   { t: 'in', list: [input, ...] }     the helm orders since the last message
 *   { t: 'cmd', c: 'sell' | 'repair' | 'join' | 'donate' | 'name', ... }
 *
 * Server to client:
 *   { t: 'welcome', ... }               once, JSON: the player, the ports, the clock
 *   snapshot                            binary, 15 a second: every ship and crate within sight
 *   { t: 's', me, ev, info }            JSON, right after each snapshot: her own ship in
 *                                       full, the events near her, names of ships new to her
 *
 * Snapshots are binary because they are most of the traffic: about 50 bytes a
 * ship, so twenty ships in sight costs some 15 kB/s.
 */
import { MASTS } from '../damage.js';
import { CLASSES } from '../ships.js';

export const MSG_SNAPSHOT = 1;
export const SEND_EVERY = 2;              // snapshots go out every second simulation step (15 Hz)
export const VIEW = 1300;                 // art px each way a captain can see ships
export const HEAR = 1600;                 // art px each way she hears about shots, splashes and the like

const CLS = Object.keys(CLASSES);
const FAC = ['none', 'crown', 'pirate', 'trade', 'garrison'];

const F_SINKING = 1, F_LOST_S = 16, F_LOST_P = 32, F_ANCHORED = 64, F_BOWER_P = 128,
  F_ANCHOR_AT = 256, F_CLUB = 512, F_WRECK = 1024, F_WRECK_P = 2048, F_OUTLAW = 4096, F_PLAYER = 8192, F_EXPLODED = 16384, F_PRIZE = 32768,
  F_STRUCK = 65536, F_SMOKE = 131072, F_GROG = 262144, F_TALLOW = 524288, F_DOUSE = 1048576, F_BOOST = 2097152, F_WANTED = 4194304;
const SHIP_BYTES = 54, ANCHOR_BYTES = 8, CRATE_BYTES = 12;

const u8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const i16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));

/** ships: Ship objects; t: the world's clock. */
export function encodeSnapshot(t, ships, crates) {
  let size = 1 + 8 + 2 + 2 + crates.length * CRATE_BYTES;
  for (const s of ships) size += SHIP_BYTES + (s.anchorAt ? ANCHOR_BYTES : 0);
  const buf = new ArrayBuffer(size), v = new DataView(buf);
  let o = 0;
  v.setUint8(o, MSG_SNAPSHOT); o += 1;
  v.setFloat64(o, t); o += 8;
  v.setUint16(o, ships.length); o += 2;
  for (const s of ships) {
    let flags = 0;
    if (s.sinking) flags |= F_SINKING;
    MASTS.forEach((m, i) => { if (s.felled[m]) flags |= 2 << i; });
    if (s.anchors.starboard.lost) flags |= F_LOST_S;
    if (s.anchors.port.lost) flags |= F_LOST_P;
    if (s.anchored) flags |= F_ANCHORED;
    if (s.bower === 'port') flags |= F_BOWER_P;
    if (s.anchorAt) flags |= F_ANCHOR_AT;
    if (s.club) flags |= F_CLUB;
    if (s.wreck) flags |= F_WRECK | (s.wreck.side > 0 ? F_WRECK_P : 0);
    if (s.outlawUntil > t) flags |= F_OUTLAW;
    if (s.owner) flags |= F_PLAYER;
    if (s.exploded) flags |= F_EXPLODED;
    if (s.prizeOf) flags |= F_PRIZE;
    if (s.ai?.struck && !s.ai.struck.stripped) flags |= F_STRUCK;   // a merchantman that has given up, waiting to be plundered
    if (s.smokeLeft > 0) flags |= F_SMOKE;                          // lying in the smoke of her smoke pots
    // her other stores at work, as anyone can see them from outside (src/client/status.js)
    if (s.grogLeft > 0) flags |= F_GROG;
    if (s.tallowLeft > 0) flags |= F_TALLOW;
    if (s.douseLeft > 0) flags |= F_DOUSE;
    if (s.boostLeft > 0) flags |= F_BOOST;
    if (s.bounty > 0) flags |= F_WANTED;                           // a captain with a price on her head (src/sim/sides.js)
    v.setUint32(o, s.id); o += 4;
    v.setUint32(o, flags); o += 4;
    v.setUint8(o, CLS.indexOf(s.cls)); o += 1;
    v.setUint8(o, FAC.indexOf(s.faction)); o += 1;
    v.setFloat32(o, s.x); o += 4;
    v.setFloat32(o, s.y); o += 4;
    v.setInt16(o, i16(s.heading * 10000)); o += 2;
    v.setInt16(o, i16(s.speed * 100)); o += 2;
    v.setInt16(o, i16(s.slip * 100)); o += 2;
    v.setInt16(o, i16(s.spin * 1000)); o += 2;
    v.setInt16(o, i16(s.sunk * 100)); o += 2;
    v.setInt8(o, Math.round(s.rudder * 100)); o += 1;
    v.setUint8(o, s.sail); o += 1;
    v.setUint8(o, u8(s.set[0] * 255)); o += 1;
    v.setUint8(o, u8(s.set[1] * 255)); o += 1;
    v.setUint8(o, u8(s.hull * 2.55)); o += 1;
    v.setUint8(o, u8(s.water * 2.55)); o += 1;
    v.setUint8(o, u8(s.crew)); o += 1;
    v.setUint8(o, u8(s.crewMax)); o += 1;
    v.setUint8(o, u8(s.fire * 255)); o += 1;
    v.setUint8(o, u8(s.drop * 255)); o += 1;
    v.setUint8(o, u8(s.cableOut * 4)); o += 1;
    v.setUint8(o, u8((s.taut || 0) * 255)); o += 1;
    for (let i = 0; i < 5; i++) { v.setUint8(o, u8((s.rigs[i]?.hp ?? 100) * 2.55)); o += 1; }
    v.setUint8(o, u8(s.reloadPort * 20)); o += 1;
    v.setUint16(o, Math.min(65535, Math.round(s.cargo))); o += 2;
    v.setUint8(o, u8(s.reloadStbd * 20)); o += 1;
    v.setUint8(o, u8((s.charred || 0) * 255)); o += 1;   // how much of her is burned black
    o += 1;                               // spare
    if (s.anchorAt) {
      v.setFloat32(o, s.anchorAt.x); o += 4;
      v.setFloat32(o, s.anchorAt.y); o += 4;
    }
  }
  v.setUint16(o, crates.length); o += 2;
  for (const c of crates) {
    v.setUint32(o, c.id); o += 4;
    v.setFloat32(o, c.x); o += 4;
    v.setFloat32(o, c.y); o += 4;
  }
  return buf;
}

/** Back to plain objects: { t, ships: [...], crates: [...] }. */
export function decodeSnapshot(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  let o = 1;
  const t = v.getFloat64(o); o += 8;
  const n = v.getUint16(o); o += 2;
  const ships = [];
  for (let k = 0; k < n; k++) {
    const s = {};
    s.id = v.getUint32(o); o += 4;
    const flags = v.getUint32(o); o += 4;
    s.cls = CLS[v.getUint8(o)]; o += 1;
    s.faction = FAC[v.getUint8(o)]; o += 1;
    s.x = v.getFloat32(o); o += 4;
    s.y = v.getFloat32(o); o += 4;
    s.heading = v.getInt16(o) / 10000; o += 2;
    s.speed = v.getInt16(o) / 100; o += 2;
    s.slip = v.getInt16(o) / 100; o += 2;
    s.spin = v.getInt16(o) / 1000; o += 2;
    s.sunk = v.getInt16(o) / 100; o += 2;
    s.rudder = v.getInt8(o) / 100; o += 1;
    s.sail = v.getUint8(o); o += 1;
    s.set = [v.getUint8(o) / 255, v.getUint8(o + 1) / 255]; o += 2;
    s.hull = v.getUint8(o) / 2.55; o += 1;
    s.water = v.getUint8(o) / 2.55; o += 1;
    s.crew = v.getUint8(o); o += 1;
    s.crewMax = v.getUint8(o); o += 1;
    s.fire = v.getUint8(o) / 255; o += 1;
    s.drop = v.getUint8(o) / 255; o += 1;
    s.cableOut = v.getUint8(o) / 4; o += 1;
    s.taut = v.getUint8(o) / 255; o += 1;
    s.rigHp = [];
    for (let i = 0; i < 5; i++) { s.rigHp.push(v.getUint8(o) / 2.55); o += 1; }
    s.reloadPort = v.getUint8(o) / 20; o += 1;
    s.cargo = v.getUint16(o); o += 2;
    s.reloadStbd = v.getUint8(o) / 20; o += 1;
    s.charred = v.getUint8(o) / 255; o += 1;
    o += 1;
    s.sinking = !!(flags & F_SINKING);
    s.felled = MASTS.map((m, i) => !!(flags & (2 << i)));
    s.lost = [!!(flags & F_LOST_S), !!(flags & F_LOST_P)];
    s.anchored = !!(flags & F_ANCHORED);
    s.bower = s.drop > 0 || s.anchored ? (flags & F_BOWER_P ? 'port' : 'starboard') : null;
    s.club = !!(flags & F_CLUB);
    s.wreck = flags & F_WRECK ? { side: flags & F_WRECK_P ? 1 : -1 } : null;
    s.outlaw = !!(flags & F_OUTLAW);
    s.player = !!(flags & F_PLAYER);
    s.exploded = !!(flags & F_EXPLODED);
    s.prize = !!(flags & F_PRIZE);
    s.struck = !!(flags & F_STRUCK);
    s.wanted = !!(flags & F_WANTED);
    s.smoke = !!(flags & F_SMOKE);
    s.grog = !!(flags & F_GROG); s.tallow = !!(flags & F_TALLOW); s.douse = !!(flags & F_DOUSE); s.boost = !!(flags & F_BOOST);
    s.anchorAt = null;
    if (flags & F_ANCHOR_AT) {
      s.anchorAt = { x: v.getFloat32(o), y: v.getFloat32(o + 4) }; o += 8;
    }
    ships.push(s);
  }
  const nc = v.getUint16(o); o += 2;
  const crates = [];
  for (let k = 0; k < nc; k++) {
    crates.push({ id: v.getUint32(o), x: v.getFloat32(o + 4), y: v.getFloat32(o + 8) });
    o += 12;
  }
  return { t, ships, crates };
}
