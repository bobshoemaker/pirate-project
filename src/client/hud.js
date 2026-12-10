/**
 * The navigation and ship's-condition HUD: a compass that turns with the
 * camera, where home and the nearest friendly port lie, a pointer at the
 * screen's edge towards home, and a plain-words report of what damage is
 * doing to her. The pictures (the compass, the ship's plan, the parchment)
 * are painted in src/client/hudart.js.
 *
 * Everything here only reads the game; the numbers come from the Ship
 * (src/sim/ship.js: waterFlow, fireTrend, canvasDrive, steering, pumping).
 */
import { SCALE } from '../sim/chart.js';

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const NM = SCALE / 60;   // art px to a nautical mile: a minute of latitude

/** The compass bearing of a world direction, 0..360 clockwise from north (world y grows south). */
export const bearing = (dx, dy) => ((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360;
export const pointName = (deg) => POINTS[Math.round(deg / 22.5) % 16];
/** A distance in art px as nautical miles, the way a chart gives it. */
export const miles = (px) => { const n = px / NM; return n < 10 ? n.toFixed(1) + ' nm' : Math.round(n) + ' nm'; };
/** Seconds as "45 s" or "3 min". */
export const clockWords = (s) => (s < 90 ? Math.max(1, Math.round(s)) + ' s' : Math.round(s / 60) + ' min');

export const level = (v, warn, bad) => (v <= bad ? 'bad' : v <= warn ? 'warn' : 'ok');
const pct = (v) => Math.round(v * 100) + '%';

/**
 * What state she is in, in words. Each row: a bar (0..100), what it is, how it
 * stands, and how bad that is. `advice` is the one thing most worth knowing.
 */
export function shipReport(p) {
  const rows = {};
  const hullWord = p.hull >= 90 ? 'Sound' : p.hull >= 60 ? 'Holed' : p.hull >= 25 ? 'Badly holed' : 'Shattered: the sea gets in everywhere';
  rows.hull = { v: p.hull, text: hullWord, lvl: level(p.hull, 60, 25) };

  const rig = p.rigging, down = p.mastNames.filter((m) => p.felled[m]);
  const rigWord = rig >= 0.9 ? 'Whole' : rig >= 0.55 ? 'Torn' : 'In rags';
  rows.sails = {
    v: rig * 100, lvl: down.length ? 'bad' : level(rig * 100, 70, 40),
    text: (down.length ? down.map((m) => m[0].toUpperCase() + m.slice(1)).join(', ') + ' mast down · ' : rigWord + ' · ') + pct(p.canvasDrive) + ' speed',
  };

  const { inflow, pumps } = p.waterFlow(), net = inflow - pumps;
  let waterWord, waterLvl, sinkIn = Infinity;
  if (p.sinking) { waterWord = 'She is going down'; waterLvl = 'bad'; }
  else if (net > 0.005) {
    sinkIn = (100 - p.water) / net;
    waterWord = `Flooding: sinks in ${clockWords(sinkIn)}`; waterLvl = 'bad';
  } else if (inflow > 0.005) { waterWord = p.water > 1 ? 'Leaking; the pumps are winning' : 'Leaking; the pumps keep up'; waterLvl = 'warn'; }
  else if (p.water > 1) { waterWord = 'Pumping her dry'; waterLvl = 'warn'; }
  else { waterWord = 'Dry'; waterLvl = 'ok'; }
  if (p.water > 10 && !p.sinking) waterWord += ` · ${pct(p.waterDrag)} speed`;
  rows.water = { v: p.water, text: waterWord, lvl: waterLvl };

  rows.rudder = { v: p.rudderHp, text: p.rudderHp >= 95 ? 'Steers well' : `Turns at ${pct(p.steering)}`, lvl: level(p.rudderHp, 70, 35) };
  rows.pumps = { v: p.pumpsHp, text: p.pumpsHp >= 95 ? 'Bail the hold at full rate' : `Bail at ${pct(p.pumping)}`, lvl: level(p.pumpsHp, 70, 35) };

  const trend = p.fire > 0 ? p.fireTrend() : 0;
  rows.fire = {
    v: p.fire * 100, lvl: trend > 0 ? 'bad' : 'warn',
    text: p.fire <= 0 ? '' : trend > 0 ? `Spreading! Magazine in ${clockWords((1 - p.fire) / trend)}` : `Being put out, ${clockWords(p.fire / -trend)}`,
  };

  const cf = p.crew / p.crewMax;
  rows.crew = {
    v: cf * 100, lvl: level(cf * 100, 70, 40),
    text: `${p.crew} of ${p.crewMax}` + (p.wounded ? ` · ${p.wounded} wounded` : '') + (cf < 0.7 ? ' · everything slower' : ''),
  };

  // the one thing most worth knowing, worst first
  let advice = '', state = 'Seaworthy', stateLvl = 'ok';
  if (p.sinking) { advice = 'She is going down. A new ship waits at your cove.'; state = 'Sinking'; stateLvl = 'bad'; }
  else if (p.fire > 0 && trend > 0) { advice = 'Fire spreading: too few hands to fight it. If it reaches the magazine she blows up.'; state = 'On fire'; stateLvl = 'bad'; }
  else if (sinkIn < Infinity) { advice = `Taking water faster than the pumps clear it. Make for port or your cove before she sinks in ${clockWords(sinkIn)}.`; state = 'Sinking'; stateLvl = 'bad'; }
  else if (p.hull < 25) { advice = 'Hull shattered: get her to a shipyard or your cove to be patched.'; state = 'In danger'; stateLvl = 'bad'; }
  else if (p.fire > 0) { advice = 'Fire! The crew is fighting it.'; state = 'On fire'; stateLvl = 'warn'; }
  else if (down.length) { advice = 'A mast is down. Masts are mended in port' + (p.spares ? ', or rig a jury mast from your spare spars.' : '.'); state = 'Damaged'; stateLvl = 'warn'; }
  else if (p.wear > 0.04) {
    const mending = [];
    if (p.rudderHp < p.stats.rudderCap) mending.push('rudder');
    if (p.pumpsHp < p.stats.pumpsCap) mending.push('pumps');
    if (p.gunsReady(1) + p.gunsReady(-1) < p.guns.length * 2) mending.push('guns');
    advice = (mending.length ? `The carpenter is mending the ${mending.join(' and ')}. ` : '') + 'Hull and sails are mended in port or at your cove.';
    state = 'Damaged'; stateLvl = p.wear > 0.3 ? 'bad' : 'warn';
  }
  return { rows, advice, state, stateLvl };
}
