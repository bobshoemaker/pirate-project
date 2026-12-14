/**
 * The weather on a voyage. Most of the time it is clear; now and then a fog
 * rolls in, lies thick for a few minutes and lifts again. In fog a captain
 * sees far less (the server sends her only the ships and cargo within
 * sightRange, src/sim/host.js), so it is weather for ambushes and escapes.
 *
 * The voyage draws its weather when it starts (planWeather): a list of events
 * { kind, start, end } in seconds of the voyage. Each rolls in over ROLL
 * seconds from its start, lies thick, and clears over ROLL seconds before its
 * end (or over its own roll, where it has one: the debug fog comes in at once). The browser is sent the list and works out the fog from the time, the
 * same way the server does (fogAt).
 */
import { VIEW } from './protocol.js';

export const FOG_VIEW = 300;     // art px a captain sees in thick fog (VIEW in clear weather): about to the screen's sides at the usual zoom
export const ROLL = 45;          // seconds for fog to roll in, and to clear
export const DEBUG_ROLL = 4;     // ...and for the debug fog, which is there to be tried at once
export const WARN = 60;          // seconds of warning in the news before it rolls in
export const SLACK = 60;         // art px past the sight range that a ship already in sight is kept, so she doesn't flicker at the edge
const LASTS = [180, 300];        // seconds from start to end, least and most
const EVERY = 25 * 60;           // about one fog to a medium voyage's 25 minutes...
// ...more in some waters than others
export const FOG_CHANCE = { tropical: 0.7, subtropical: 1, mediterranean: 0.55, northern: 1.6 };

/**
 * A voyage's weather: length in seconds, climate (src/sim/maps.js CLIMATES). About one fog in 25 minutes
 * (none or one in a short voyage, one or two in a long one), never in the first two minutes or the last,
 * never two within three minutes of each other. rand: a source of numbers in [0, 1), for tests.
 */
export function planWeather(length, climate, rand = Math.random) {
  const expect = (length / EVERY) * (FOG_CHANCE[climate] ?? 1);
  const n = Math.min(3, Math.floor(expect + rand()));
  const events = [];
  for (let tries = 0; events.length < n && tries < 40; tries++) {
    const lasts = LASTS[0] + rand() * (LASTS[1] - LASTS[0]);
    const lo = 120, hi = length - 60 - lasts;
    if (hi <= lo) break;
    const start = lo + rand() * (hi - lo), end = start + lasts;
    if (events.some((e) => start < e.end + 180 && end > e.start - 180)) continue;
    events.push({ kind: 'fog', start: Math.round(start), end: Math.round(end) });
  }
  return events.sort((a, b) => a.start - b.start);
}

const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** How thick the fog lies at time t, 0 (clear) to 1 (thick). */
export function fogAt(events, t) {
  let f = 0;
  for (const e of events || []) {
    if (e.kind !== 'fog' || t <= e.start || t >= e.end) continue;
    f = Math.max(f, smooth(Math.min(t - e.start, e.end - t) / (e.roll || ROLL)));
  }
  return f;
}

/** How far into its roll a fog is when it lies this thick (smooth's inverse), 0 to 1. */
export function rolledFor(amount) {
  const y = Math.min(1, Math.max(0, amount));
  return 0.5 - Math.sin(Math.asin(1 - 2 * y) / 3);
}

/** How far a captain can see in that much fog, in art px. */
export function sightRange(fog) {
  return VIEW + (FOG_VIEW - VIEW) * fog;
}

/** The compass point the wind blows from, for the news: the fog comes in on it. */
export function windward(angle) {
  // the wind's angle is where it blows towards, x east and y south; it comes from the other way
  const from = Math.atan2(-Math.sin(angle), -Math.cos(angle));
  const names = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];
  return names[((Math.round(from / (Math.PI / 4)) % 8) + 8) % 8];
}
