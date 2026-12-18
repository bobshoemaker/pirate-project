/**
 * Ships run into each other: they never pass through one another, and a hard
 * blow stoves in planking, holes her, throws men off their feet and shoves both
 * ships round. How hard depends on how fast they close and how heavy each is:
 * a galleon at full sail rolls a sloop aside, a nudge at steerage way does nothing.
 *
 * Each hull is a capsule down her keel, as wide as the hull. World.tick calls
 * collide() after the ships have moved; it pushes overlapping hulls apart,
 * trades momentum between them, deals the damage, and says what happened in a
 * 'ram' event (a blow, for the splinters and the crunch) or a 'scrape' (hulls
 * grinding along each other).
 */
import { clamp } from './ship.js';
import { loseCrew, poisson, crowd } from '../damage.js';

const REACH = 80;          // art px: no two hulls are further apart than this between centres and still touch
const BOUNCE = 0.25;       // how much of the closing speed comes back out of the blow (oak gives, it doesn't spring)
const HARMLESS = 7;        // art px/s of closing speed that does no harm: fenders, a nudge
const HARM = 0.225;        // hull points per unit of blow: shared mass x (closing speed - HARMLESS) ^ 1.3
const SPIN_SHARE = 0.45;   // the water resists the shove round: part of the twist is lost
const SPIN_MAX = 0.9;       // rad/s the blow can set her turning at most
export const RAM_HARM = 2;        // an iron ram doubles the harm to the ship it strikes bow first
export const RAM_SELF = 1 / 3;    // and her own bow takes a third of what it would
const BLOW_GAP = 0.6;      // s: one blow per pair, then they grind
const SCRAPE_GAP = 0.35;   // s between scrape events while hulls grind along each other

/** How heavy she is: her class's inertia and a full hold. */
export function mass(s) {
  const m = (s.stats?.inertia ?? 1) * (1 + 0.5 * (s.laden ?? 0));
  return s.anchorAt ? m * 2.5 : m;     // her cable holds her against the blow
}

/** Her keel as a segment and her hull's half-width. */
function hullOf(s) {
  const r = s.info.beam * 0.8 + 1, end = Math.max(0, s.half - r);
  const fx = Math.cos(s.heading), fy = Math.sin(s.heading);
  return { r, fx, fy, ax: s.x - fx * end, ay: s.y - fy * end, bx: s.x + fx * end, by: s.y + fy * end };
}

/** The closest points between two segments: [px, py, qx, qy]. */
function closest(a, b) {
  const d1x = a.bx - a.ax, d1y = a.by - a.ay, d2x = b.bx - b.ax, d2y = b.by - b.ay;
  const rx = a.ax - b.ax, ry = a.ay - b.ay;
  const A = d1x * d1x + d1y * d1y, E = d2x * d2x + d2y * d2y, F = d2x * rx + d2y * ry;
  let s = 0, t = 0;
  if (A < 1e-9 && E < 1e-9) return [a.ax, a.ay, b.ax, b.ay];
  if (A < 1e-9) t = clamp(F / E, 0, 1);
  else {
    const C = d1x * rx + d1y * ry;
    if (E < 1e-9) s = clamp(-C / A, 0, 1);
    else {
      const B = d1x * d2x + d1y * d2y, den = A * E - B * B;
      s = den > 1e-9 ? clamp((B * F - C * E) / den, 0, 1) : 0;
      t = (B * s + F) / E;
      if (t < 0) { t = 0; s = clamp(-C / A, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((B - C) / A, 0, 1); }
    }
  }
  return [a.ax + d1x * s, a.ay + d1y * s, b.ax + d2x * t, b.ay + d2y * t];
}

/** Her velocity through the water at a point (art px/s): way on, leeway, and her swing. */
function velAt(s, h, px, py) {
  const rx = px - s.x, ry = py - s.y;
  return [h.fx * s.speed - h.fy * s.slip - s.spin * ry, h.fy * s.speed + h.fx * s.slip + s.spin * rx];
}

/** Give her a shove of (jx, jy) at a point: it changes her way, her leeway and her swing. */
function shove(s, h, m, I, jx, jy, px, py) {
  const dvx = jx / m, dvy = jy / m;
  s.speed += dvx * h.fx + dvy * h.fy;
  s.slip += -dvx * h.fy + dvy * h.fx;
  const rx = px - s.x, ry = py - s.y;
  s.spin = clamp(s.spin + (rx * jy - ry * jx) / I * SPIN_SHARE, -SPIN_MAX, SPIN_MAX);
}

/** Where along her the blow lands, and how stout she is there: the bow is built to take it, the stern is glass. */
function stoutness(s, h, px, py) {
  const al = (px - s.x) * h.fx + (py - s.y) * h.fy, u = al / s.half;
  if (u > 0.55) return { part: 'bow', k: 0.45 };
  if (u < -0.6) return { part: 'stern', k: 1.3 };
  return { part: 'side', k: 1 };
}

/**
 * Keep every pair of hulls apart and settle the blows. ships: the ships at sea;
 * near(x, y, r) finds ships around a point; hit(victim, by, pts, part, other, close) is
 * told of each ship that took harm; touch(s) after a ship has been pushed, to
 * keep her off the land. contacts: a Map the caller keeps, for one blow per meeting.
 * apart(a, b): true for a pair that is let be (lashed together for boarding).
 */
export function collide(ships, near, now, contacts, emit, hit, touch, apart = () => false) {
  const seen = new Set();
  for (const a of ships) {
    if (a.gone || (a.sinking && a.sunk > 10)) continue;
    for (const b of near(a.x, a.y, REACH)) {
      if (b.id <= a.id || b.gone || (b.sinking && b.sunk > 10) || apart(a, b)) continue;
      const ha = hullOf(a), hb = hullOf(b);
      const [px, py, qx, qy] = closest(ha, hb);
      let nx = qx - px, ny = qy - py;
      const d = Math.hypot(nx, ny), min = ha.r + hb.r;
      if (d >= min) continue;
      if (d > 1e-6) { nx /= d; ny /= d; } else { nx = -ha.fy; ny = ha.fx; }   // keels crossing: push her abeam
      const key = a.id * 1e6 + b.id;
      seen.add(key);
      const ma = mass(a), mb = mass(b);
      // she pivots about her middle: a long, heavy hull is hard to twist
      const Ia = ma * (a.half * a.half) / 3, Ib = mb * (b.half * b.half) / 3;
      // where they touch: on the surface of each, halfway through the overlap
      const cx = (px + qx) / 2, cy = (py + qy) / 2;

      // push them apart, the lighter further
      const over = min - d, wa = mb / (ma + mb), wb = ma / (ma + mb);
      a.x -= nx * over * wa; a.y -= ny * over * wa;
      b.x += nx * over * wb; b.y += ny * over * wb;

      // the blow: closing speed along the line between them
      const [vax, vay] = velAt(a, ha, cx, cy), [vbx, vby] = velAt(b, hb, cx, cy);
      const rvx = vbx - vax, rvy = vby - vay;
      const vn = rvx * nx + rvy * ny;                 // below zero: closing
      const ra = (cx - a.x) * ny - (cy - a.y) * nx, rb = (cx - b.x) * ny - (cy - b.y) * nx;
      const k = 1 / ma + 1 / mb + ra * ra / Ia * SPIN_SHARE + rb * rb / Ib * SPIN_SHARE;
      const c = contacts.get(key);
      if (vn < 0) {
        const j = -(1 + BOUNCE) * vn / k;
        shove(a, ha, ma, Ia, -nx * j, -ny * j, cx, cy);
        shove(b, hb, mb, Ib, nx * j, ny * j, cx, cy);
        // the hulls drag along each other: friction takes off some of the sliding
        const tx = -ny, ty = nx, vt = rvx * tx + rvy * ty;
        const jt = clamp(-vt / k, -0.3 * j, 0.3 * j);
        shove(a, ha, ma, Ia, -tx * jt, -ty * jt, cx, cy);
        shove(b, hb, mb, Ib, tx * jt, ty * jt, cx, cy);

        const close = -vn;
        const fresh = !c || now - c.blow > BLOW_GAP;
        if (close > HARMLESS * 0.6 && fresh) {
          // the harm: the energy of the blow, shared; a small ship takes more of it, and the bow stands it best
          const mu = ma * mb / (ma + mb), pts = HARM * mu * Math.max(0, close - HARMLESS) ** 1.3;
          const sa = stoutness(a, ha, cx, cy), sb = stoutness(b, hb, cx, cy);
          // who did the ramming: the one coming on fastest at the point of the blow
          const ca = vax * nx + vay * ny, cb = -(vbx * nx + vby * ny);
          const rammer = ca >= cb ? a : b, rammed = rammer === a ? b : a;
          for (const [s, st, other, ost] of [[a, sa, b, sb], [b, sb, a, sa]]) {
            const share = Math.sqrt(2 * mass(other) / (ma + mb));
            // an iron ram (a fitting): what she runs into bow first takes RAM_HARM the blow, and her own bow RAM_SELF of it
            const ram = (st.part === 'bow' && s.stats?.ram ? RAM_SELF * (s.stats.ramSelf ?? 1) : 1) * (ost.part === 'bow' && other.stats?.ram ? RAM_HARM * (other.stats.ramHarm ?? 1) : 1);
            const p = pts * st.k * share * ram * (s.hullScale ?? 1);
            // (the last word: whether it was the other's iron ram that struck her, which no one fits by accident)
            if (p > 0.05) hit(s, s === rammed ? rammer : null, p, st.part, other, close, ost.part === 'bow' && !!other.stats?.ram);
          }
          // the strength of the blow on a 0..1 scale, for the eye and the ear
          const power = clamp(Math.sqrt(mu) * close / 55, 0, 1);
          emit({ t: 'ram', a: a.id, b: b.id, x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10,
            nx: Math.round(nx * 100) / 100, ny: Math.round(ny * 100) / 100, p: Math.round(power * 100) / 100, by: rammer.id });
          contacts.set(key, { blow: now, scrape: now });
        } else if (!c) contacts.set(key, { blow: -1e9, scrape: now });
      }
      // grinding along each other's side
      const cc = contacts.get(key);
      const slide = Math.abs(rvx * -ny + rvy * nx);
      if (cc && slide > 12 && now - cc.scrape > SCRAPE_GAP) {
        cc.scrape = now;
        emit({ t: 'scrape', a: a.id, b: b.id, x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10, p: Math.round(clamp(slide / 50, 0, 1) * 100) / 100 });
      }
      touch(a); touch(b);
    }
  }
  // forget meetings that are over, after a moment (so a bounce and a second blow count once)
  for (const [key, c] of contacts) if (!seen.has(key) && now - Math.max(c.blow, c.scrape) > 1.5) contacts.delete(key);
}

/** What a blow does to her beyond the hull points: men thrown down. */
export function blowHarm(s, pts, part, rng = Math.random) {
  s.hull = Math.max(0, s.hull - pts);
  const out = { killed: 0, text: null };
  if (pts > 2.5) {
    out.killed = loseCrew(s, poisson(0.12 * pts * crowd(s), rng), rng);
  }
  out.text = pts > 12 ? 'Stove in! Her timbers crack' : pts > 5 ? 'Rammed: planking stove in' : pts > 2.5 ? 'A hard knock against her side' : null;
  return out;
}


/**
 * For the browser's prediction of its own ship: push her out of the hulls of
 * the others as they are drawn (the server settles the blow; this only keeps
 * her from sliding into them while its word is on the way). others: [{ x, y,
 * heading, half, info }].
 */
export function keepClear(s, others) {
  for (const o of others) {
    if (Math.abs(o.x - s.x) > REACH || Math.abs(o.y - s.y) > REACH) continue;
    const ha = hullOf(s), hb = hullOf(o);
    const [px, py, qx, qy] = closest(ha, hb);
    const dx = qx - px, dy = qy - py, d = Math.hypot(dx, dy), min = ha.r + hb.r;
    if (d >= min || d < 1e-6) continue;
    s.x -= dx / d * (min - d); s.y -= dy / d * (min - d);
    // moving into her, she loses that way
    const vn = (Math.cos(s.heading) * s.speed) * dx / d + (Math.sin(s.heading) * s.speed) * dy / d;
    if (vn > 0) s.speed = Math.max(0, s.speed - vn * 0.5);
  }
}
