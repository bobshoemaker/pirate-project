/**
 * A captain's cove and what can be built there. Each building has levels; the
 * first entry of `levels` is what every new cove starts with (level 0 of a
 * building that starts at 0 means it isn't there yet). Each level after that
 * costs gold and takes time, and only one thing is built at a time. Building
 * goes on while the captain is away.
 *
 * Shared by the server and the browser: the world applies the effects, the
 * build screen shows them, and the renderer draws each building at its level.
 */

export const BUILDINGS = [
  {
    id: 'warehouse', name: 'Warehouse', blurb: 'Holds cargo between voyages. Other captains can raid it.',
    levels: [
      { name: 'Timber shed', warehouse: 3000 },
      { name: 'Warehouse', warehouse: 6000, cost: 600, mins: 3 },
      { name: 'Warehouses and crane', warehouse: 10000, cost: 1800, mins: 8 },
    ],
  },
  {
    id: 'strongroom', name: 'Strongroom', blurb: 'Nobody can take what is locked in here, and it stays yours if the shipyard is given up.',
    levels: [
      { name: 'Stone strongroom', vault: 400 },
      { name: 'Vaulted strongroom', vault: 1000, cost: 800, mins: 4 },
      { name: 'Treasure tower', vault: 2000, cost: 2500, mins: 10 },
    ],
  },
  {
    id: 'battery', name: 'Battery', blurb: 'Shore guns that fire on a raider while their party is ashore.',
    levels: [
      { name: 'One gun', guns: 1, every: 4 },
      { name: 'Two-gun battery', guns: 1, every: 2.5, cost: 700, mins: 4 },
      { name: 'Four-gun battery', guns: 2, every: 2.5, cost: 2000, mins: 10 },
    ],
  },
  {
    id: 'palisade', name: 'Palisade', blurb: 'Walls round the stores: a raiding party needs longer and carries off less.',
    levels: [
      { name: 'None', raidTime: 20, raidShare: 0.4, none: true },
      { name: 'Stockade', raidTime: 30, raidShare: 0.3, cost: 500, mins: 3 },
      { name: 'Stone wall and gate', raidTime: 45, raidShare: 0.2, cost: 1500, mins: 8 },
    ],
  },
  {
    id: 'slipway', name: 'Careenage', blurb: 'Where your own hands patch her up. Better works mend her further.',
    levels: [
      { name: 'Beach', patch: 70, none: true },
      { name: 'Careening beach', patch: 85, cost: 600, mins: 3 },
      { name: 'Slipway', patch: 100, cost: 1800, mins: 8 },
    ],
  },
];

export const BUILDING = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));

/** A fresh cove's levels: every building at its first level. */
export const startLevels = () => Object.fromEntries(BUILDINGS.map((b) => [b.id, 0]));

/** Levels as saved, made safe: missing or out-of-range entries fall back to the start. */
export function cleanLevels(lv) {
  const out = startLevels();
  for (const b of BUILDINGS) {
    const n = Math.floor(Number(lv?.[b.id]));
    if (n >= 0 && n < b.levels.length) out[b.id] = n;
  }
  return out;
}

/** What a cove at these levels gives: storage, guns, how raids go, how far she is patched. */
export function coveStats(lv) {
  const out = {};
  for (const b of BUILDINGS) {
    const { name, cost, mins, none, ...effects } = b.levels[lv?.[b.id] || 0];
    Object.assign(out, effects);
  }
  return out;
}

/** The next level of a building, or null if it is built as far as it goes. */
export function nextLevel(lv, id) {
  const b = BUILDING[id];
  if (!b) return null;
  const n = (lv[id] || 0) + 1;
  return n < b.levels.length ? { n, ...b.levels[n] } : null;
}

/** Levels as a short array in BUILDINGS order, for sending to everyone. */
export const packLevels = (lv) => BUILDINGS.map((b) => lv[b.id] || 0);
export const unpackLevels = (a) => cleanLevels(Object.fromEntries(BUILDINGS.map((b, i) => [b.id, a?.[i]])));

/**
 * Where each building stands, in art px in the cove's own frame: `x` along the
 * shore, `y` out to sea (negative is inland). The yard (warehouse, strongroom,
 * palisade, battery) sits a little inland, moved back from the water as far
 * as it needs to stand on dry land; the jetty and the careenage stay at the
 * water's edge.
 */
export const PLOTS = {
  ground: { at: 'yard', x: 0, y: -30 },
  warehouse: { at: 'yard', x: -18, y: -33 },
  strongroom: { at: 'yard', x: 19, y: -33 },
  palisade: { at: 'yard', x: 0, y: -33 },
  battery: { at: 'yard', x: 29, y: 0 },
  jetty: { at: 'shore', x: 0, y: 15 },
  gate: { at: 'yard', x: 0, y: -12 },
  slipway: { at: 'shore', x: -27, y: 0 },
};

/** Points of the yard that must be dry land, in the same frame. */
export const YARD_CORNERS = [[-40, -56], [40, -56], [-40, -10], [40, -10], [0, -33], [0, -56], [-40, -33], [40, -33]];

/**
 * A point in a cove's frame, in the world. origin: { x, y } on the chart;
 * heading: out to sea. The frame matches a slice strip's (+y is the way it
 * faces, +x its art's +x), so each building's art lines up with its plot.
 */
export function coveToWorld(ox, oy, heading, x, y) {
  const c = Math.cos(heading), s = Math.sin(heading);
  return [ox + c * y + s * x, oy + s * y - c * x];
}

/** Where a building stands in the world. b: a base with sx, sy (the yard), jx, jy (the shore) and heading. */
export function plotAt(b, id) {
  const p = PLOTS[id];
  return p.at === 'yard' ? coveToWorld(b.sx, b.sy, b.heading, p.x, p.y) : coveToWorld(b.jx, b.jy, b.heading, p.x, p.y);
}

/** What a building does at a level, in a few words for the build screen. */
export function effect(id, n) {
  const l = BUILDING[id].levels[n];
  switch (id) {
    case 'warehouse': return `holds ${l.warehouse.toLocaleString('en')}`;
    case 'strongroom': return `keeps ${l.vault.toLocaleString('en')} safe`;
    case 'battery': return `${l.guns * 2} shot every ${l.every} s at raiders`;
    case 'palisade': return `raids take ${l.raidTime} s, carry off ${Math.round(l.raidShare * 100)}%`;
    case 'slipway': return l.patch < 100 ? `patches her hull to ${l.patch}%` : 'makes her as good as new';
    default: return '';
  }
}
