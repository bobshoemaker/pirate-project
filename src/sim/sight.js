/**
 * What a captain can see: land stands in the way. From her masthead a lookout
 * sees over a low cay, a sandspit or a thin point (the cays are not on the
 * chart's land at all), but not through a body of land: a line of sight is
 * blocked once it crosses more than BLOCK art px of land.
 *
 * The server sends each captain only the ships and cargo she can see (Host),
 * and the browser mists over the water she can't (sightRays, the water shader),
 * so the same rule decides both. A ship near the limit doesn't flicker in and
 * out: one in sight stays so until a little more land is between them (SLACK).
 */

export const BLOCK = 40;        // art px of land a line of sight can cross and still see past
export const SLACK = 24;        // ...and a little more once she is in sight, so it doesn't flicker at the limit
const STEP = 8;                 // art px between the samples along a line

/** How much land lies along the line from (ax, ay) to (bx, by), in art px, stopping once it passes `limit`. */
export function landBetween(chart, ax, ay, bx, by, limit = Infinity) {
  const d = Math.hypot(bx - ax, by - ay);
  const n = Math.max(1, Math.ceil(d / STEP)), step = d / n;
  let land = 0;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (chart.dist(ax + (bx - ax) * t, ay + (by - ay) * t) < 0 && (land += step) > limit) break;
  }
  return land;
}

/** Whether a ship at (ax, ay) can see (bx, by); `was` whether she could a moment ago. */
export function sees(chart, ax, ay, bx, by, was = false) {
  const limit = BLOCK + (was ? SLACK : 0);
  return landBetween(chart, ax, ay, bx, by, limit) <= limit;
}

/**
 * How far she can see in each of n directions round (x, y), out to `range`: where a ray from her
 * has crossed BLOCK of land. out[i] is for the direction i / n of a turn from +x (towards +y).
 */
export function sightRays(chart, x, y, range, n = 256, out = new Float32Array(n)) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
    let land = 0, r = range;
    for (let d = STEP; d < range; d += STEP) {
      if (chart.dist(x + dx * d, y + dy * d) < 0 && (land += STEP) > BLOCK) { r = d; break; }
    }
    out[i] = r;
  }
  return out;
}
