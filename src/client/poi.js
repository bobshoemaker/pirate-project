/**
 * A voyage's lesser points of interest, as they look and what they offer:
 *
 *   hamlets    farmsteads, hamlets and old ruined watchtowers scattered over
 *              the country inland, out of reach from the sea. Only scenery:
 *              placed here, the same for every captain on the same map (a
 *              seeded scatter over the chart), never by the server.
 *   flotsam    the wrecks and castaways the server keeps (src/sim/salvage.js):
 *              derelict hulls riding low with their masts shot away, and
 *              survivors on a raft of planks, drifting with the wind between
 *              its word on them.
 *   hover      what the pointer is over, a site, a way out, a hamlet, a wreck
 *              or a raft, and the card that says what it is and what can be
 *              done there.
 */
import { Ship } from '../sim/ship.js';
import { MASTS } from '../damage.js';
import { SITE_KINDS } from '../sim/maps.js';
import { CLASSES } from '../ships.js';
import { MARKETS, TRIBE } from '../sim/settlements.js';
import { CAST_SPEED, WRECK_SPEED } from '../sim/salvage.js';
import { groundHeight } from './coast.js';
import { ITEMS, LOOT_REACH, LOOT_SPEED, SEARCH_TIME } from '../sim/inventory.js';
import { miles } from './hud.js';

const TAU = Math.PI * 2;
const KN = 0.2;                    // knots per px/s, as the HUD reckons speed (src/main.js)

// ---------------------------------------------------------------------------
// Hamlets
// ---------------------------------------------------------------------------
const HAMLET = {
  farm:   { name: 'Farmstead', r: 16, houses: [1, 2] },
  hamlet: { name: 'Hamlet', r: 26, houses: [3, 5] },
  ruin:   { name: 'Old watchtower', r: 22, houses: [0, 1] },
};

function seeded(text) {
  let s = 2166136261;
  for (const ch of text) s = Math.imul(s ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/**
 * The hamlets inland on a voyage's map: [{ id, kind, name, x, y, r, houses:
 * [[x, y, lift, big]], walls, style, heading, lift }]. drawn: the drawn coast
 * (src/client/coast.js); cliffs: the climate's; places: layout()'s; room: how
 * many the land shader can still keep clear of woods and rivers.
 */
export function placeHamlets(map, chart, drawn, cliffs, places, room = 20) {
  const rnd = seeded(`hamlets:${map.id}`);
  const W = chart.frame.w, H = chart.frame.h, STEP = 300;
  const style = places.find((q) => q.houses)?.houses || 'timber';
  const walls = places.find((q) => q.walls)?.walls || 'stone';
  const ground = (x, y) => groundHeight(drawn, cliffs, x, y);
  const found = [];
  for (let gy = 260; gy < H - 260; gy += STEP) {
    for (let gx = 260; gx < W - 260; gx += STEP) {
      const x = gx + (rnd() - 0.5) * STEP * 0.8, y = gy + (rnd() - 0.5) * STEP * 0.8, roll = rnd(), pick = rnd();
      if (roll > 0.42) continue;
      const d = drawn(x, y);
      if (d > -110 || d < -1300) continue;
      if (places.some((q) => Math.hypot(q.fort.x - x, q.fort.y - y) < 380)) continue;
      if (found.some((o) => Math.hypot(o.x - x, o.y - y) < 520)) continue;
      const h0 = ground(x, y);
      if (h0 > 26) continue;
      // flat enough to farm: the ground round about within a few slices of its middle
      if ([[24, 0], [-24, 0], [0, 24], [0, -24]].some(([dx, dy]) => Math.abs(ground(x + dx, y + dy) - h0) > 5)) continue;
      found.push({ x, y, h0, pick });
    }
  }
  // the best spread: shuffle, then keep as many as there is room for
  for (let i = found.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [found[i], found[j]] = [found[j], found[i]]; }
  return found.slice(0, Math.max(0, room)).map((f, i) => {
    const kind = f.pick < 0.38 ? 'farm' : f.pick < 0.84 ? 'hamlet' : 'ruin', k = HAMLET[kind];
    const heading = rnd() * TAU, n = k.houses[0] + Math.floor(rnd() * (k.houses[1] - k.houses[0] + 1));
    const houses = [];
    const start = kind === 'ruin' ? 1 : 0;      // the tower stands in the middle of a ruin
    for (let tries = 0; tries < 60 && houses.length < n; tries++) {
      const a = rnd() * TAU, r = houses.length + start ? 10 + rnd() * k.r : 0;
      const x = f.x + Math.cos(a) * r, y = f.y + Math.sin(a) * r;
      if (drawn(x, y) > -40 || houses.some((o) => Math.hypot(o[0] - x, o[1] - y) < 16) || (start && r < 18)) continue;
      const lift = ground(x, y);
      if (Math.abs(lift - f.h0) > 4) continue;
      houses.push([x, y, lift, houses.length === 0 && kind === 'hamlet']);
    }
    return { id: `${map.id}-h${i}`, kind, name: k.name, x: f.x, y: f.y, r: k.r, houses, walls, style, heading, lift: f.h0 };
  });
}

// ---------------------------------------------------------------------------
// Wrecks and castaways
// ---------------------------------------------------------------------------
const hulls = new Map();          // class -> { tex name, mast cuts }
function hullOf(cls) {
  let h = hulls.get(cls);
  if (!h) {
    const s = new Ship(cls, 0, 0, 0, -1);
    // her fore and mizzen shot away to stumps; the mainmast still stands, bare of its yards
    h = { tex: s.tex, cut: MASTS.map((m, i) => (i !== 1 && s.mastBase?.[m] != null ? s.mastBase[m] + 10 : 0)) };
    hulls.set(cls, h);
  }
  return h;
}

const PLANK = [0.6, 0.44, 0.27], PLANK_DARK = [0.4, 0.28, 0.17];
const LEGS = [0.26, 0.2, 0.16], SKIN = [0.93, 0.74, 0.58];
const SHIRTS = [[0.85, 0.82, 0.74], [0.52, 0.2, 0.16], [0.3, 0.38, 0.55], [0.7, 0.6, 0.38]];

export class Flotsam {
  constructor() {
    this.wrecks = new Map();        // id -> the server's word, and how it is drawn
    this.castaways = new Map();
    this.wind = [0, 0];
    this.rumours = new Set();       // wrecks a captain has been told of
  }

  /** The server's word (a 'flotsam' event, or the voyage's sea when joining). */
  set(sea, now) {
    if (!sea) return;
    this.wind = sea.wind || [0, 0];
    const seen = new Set();
    for (const w of sea.wrecks || []) {
      seen.add(w.id);
      const o = this.wrecks.get(w.id) || { phase: (w.id * 1.7) % TAU };
      Object.assign(o, w);
      this.wrecks.set(w.id, o);
    }
    for (const id of this.wrecks.keys()) if (!seen.has(id)) this.wrecks.delete(id);
    seen.clear();
    for (const c of sea.castaways || []) {
      seen.add(c.id);
      const o = this.castaways.get(c.id);
      if (o) { o.tx = c.x; o.ty = c.y; o.n = c.n; o.left = c.left; o.at = now; o.from = c.from; }
      else this.castaways.set(c.id, { ...c, tx: c.x, ty: c.y, at: now, phase: (c.id * 2.3) % TAU });
    }
    for (const id of this.castaways.keys()) if (!seen.has(id)) this.castaways.delete(id);
  }

  /** Drift the rafts with the wind, easing onto the server's word. */
  update(dt) {
    const [wx, wy] = this.wind;
    for (const c of this.castaways.values()) {
      c.tx += wx * dt; c.ty += wy * dt;
      const k = 1 - Math.exp(-dt * 2);
      c.x += (c.tx - c.x) * k; c.y += (c.ty - c.y) * k;
      if (c.left > 0) c.left -= dt;
    }
  }

  /** The derelicts near the camera, as stacks. */
  stacks(tex, cam, t) {
    const out = [];
    for (const w of this.wrecks.values()) {
      if (Math.abs(w.x - cam.x) > 1500 || Math.abs(w.y - cam.y) > 1500) continue;
      const h = hullOf(w.cls), tx = tex[h.tex];
      if (!tx) continue;
      // picked clean, she settles and goes down, from when she is first drawn so: timed by the clock she is drawn by
      // (the game's, t), as one taken from another would leave her rising out of the water instead
      if (w.emptied && w.emptiedAt == null) w.emptiedAt = t;
      const settle = w.emptiedAt != null ? Math.max(0, Math.min(40, (t - w.emptiedAt) * 0.35)) : 0;
      w.stack ||= { tex: tx, x: w.x, y: w.y, heading: w.heading, ao: 3, foamRing: 0.38, shallows: false, mastCut: h.cut, holes: 0.55, deploy: [0, 0], anchorHide: [1, 1] };
      const s = w.stack;
      s.roll = 0.3 + Math.sin(t * 0.7 + w.phase) * 0.03;
      s.pitch = 0.06 + Math.sin(t * 0.9 + w.phase * 2) * 0.025;   // down by the head
      s.sunk = 7 + settle + Math.sin(t * 0.8 + w.phase) * 0.3;
      if (s.sunk < 40) out.push(s);
    }
    return out;
  }

  /**
   * The castaways: a raft of planks with its people on it, one of them waving,
   * as dots (dot(x, y, z, colour, r)) and a ring of foam (foam(x, y, r, alpha)).
   */
  draw(dot, foam, cam, t) {
    // wreckage round each derelict: planks and spars drifting about her
    for (const w of this.wrecks.values()) {
      if (Math.abs(w.x - cam.x) > 1200 || Math.abs(w.y - cam.y) > 1200 || w.emptied) continue;
      for (let i = 0; i < 9; i++) {
        const a = w.phase * 3 + i * 2.4, r = 22 + ((i * 37) % 23) + Math.sin(t * 0.3 + i) * 1.5;
        const x = w.x + Math.cos(a) * r, y = w.y + Math.sin(a) * r * 0.8, z = 0.3 + Math.sin(t * 1.7 + i) * 0.2;
        const ang = a * 1.7, ux = Math.cos(ang), uy = Math.sin(ang), len = i % 3 ? 2 : 4;
        for (let u = -len; u <= len; u++) dot(x + ux * u * 0.8, y + uy * u * 0.8, z, i % 2 ? PLANK : PLANK_DARK, 0.5);
        if (i % 3 === 0) foam(x, y, 3, 0.2);
      }
    }
    for (const c of this.castaways.values()) {
      if (Math.abs(c.x - cam.x) > 1200 || Math.abs(c.y - cam.y) > 1200) continue;
      foam(c.x, c.y, 9, 0.3 + 0.12 * Math.sin(t * 2.4 + c.phase));
      this.raft(c, dot, t);
    }
  }

  /** One raft and its people, as dots. */
  raft(c, dot, t) {
    const bob = Math.sin(t * 1.9 + c.phase) * 0.35, a = c.phase;
    const fx = Math.cos(a), fy = Math.sin(a), nx = -fy, ny = fx;
    // the planks, lashed side by side
    for (let i = -4; i <= 4; i++) {
      for (let j = -3; j <= 3; j++) {
        const u = i * 0.9, v = j * 1.1;
        dot(c.x + fx * u + nx * v, c.y + fy * u + ny * v, 0.4 + bob, j % 2 ? PLANK_DARK : PLANK, 0.62);
      }
    }
    // her people: sitting huddled, and one standing who waves an arm
    const n = Math.min(6, c.n);
    for (let k = 0; k < n; k++) {
      const u = (k - (n - 1) / 2) * 1.3, v = k % 2 ? 1.2 : -1.2;
      const x = c.x + fx * u + nx * v, y = c.y + fy * u + ny * v, z = 0.9 + bob, shirt = SHIRTS[(c.id + k) % SHIRTS.length];
      if (k === 0) {
        dot(x, y, z, LEGS); dot(x, y, z + 0.9, shirt); dot(x, y, z + 1.7, shirt); dot(x, y, z + 2.6, SKIN);
        const wave = Math.sin(t * 7 + c.phase) * 0.8;
        dot(x + nx * wave, y + ny * wave, z + 3.4, SKIN, 0.4);
      } else { dot(x, y, z, shirt); dot(x, y, z + 0.9, SKIN); }
    }
  }
}

// ---------------------------------------------------------------------------
// Hover: what the pointer is over, and the card that says what it is
// ---------------------------------------------------------------------------
/**
 * What lies under a point on the sea (wx, wy): the nearest of the sites, ways
 * out, hamlets, wrecks and rafts that it falls within, or null. Returns
 * { kind, ref, x, y, z, r }: where it is, and about how big.
 */
export function pickPoi(wx, wy, { sites = [], edges = [], hamlets = [], flotsam = null, crates = [] }) {
  let best = null, bd = Infinity;
  const offer = (kind, ref, x, y, r, z = 0, ring = r) => {
    const d = Math.hypot(wx - x, wy - y) / r;
    if (d < 1 && d < bd) { bd = d; best = { kind, ref, x, y, z, r: ring }; }
  };
  // small things afloat come first: under the pointer, they win over a big ring or town they lie inside
  for (const c of crates) offer('crate', c, c.x, c.y, 20, 1, 6);
  for (const c of flotsam?.castaways.values() || []) offer('castaways', c, c.x, c.y, 26, 0, 14);
  if (best) return best;
  for (const w of flotsam?.wrecks.values() || []) offer('wreck', w, w.x, w.y, 46, 0, 36);
  for (const q of sites) offer('site', q, q.fx, q.fy, q.radius + 30, 0, q.radius + 14);
  for (const h of hamlets) offer('hamlet', h, h.x, h.y, h.r + 22, h.lift, h.r + 10);
  for (const e of edges) offer('edge', e, e.x, e.y, e.r, 0, e.r);
  return best;
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);

/**
 * The card for what the pointer is over: { title, kind, lines, acts }, acts
 * being [label, available]. ctx: { me (our ship), profile, landRange, landSpeed }.
 */
export function describePoi(hit, { me, profile, landRange, landSpeed, closesIn = () => null }) {
  const v = profile?.voyage, ship = profile?.ship;
  const off = (x, y) => (me ? Math.hypot(me.x - x, me.y - y) : Infinity);
  const far = (x, y, reach) => { const d = off(x, y); return d <= reach ? 'Within reach' : `${miles(d)} off`; };
  const q = hit.ref;
  if (hit.kind === 'site') {
    const k = SITE_KINDS[q.kind], settled = k.settled;
    const sacked = q.sacked || (q.loot < 10 && q.people <= 0);
    const remembers = v?.unwelcome?.includes(q.id), unwelcome = remembers || !!v?.raided, explored = v?.explored?.includes(q.id);
    const lines = [], acts = [];
    if (k.native) {
      lines.push(`${q.noun === 'Camp' ? 'A camp' : 'A tribe’s camp'} of huts back from the beach. Nothing to trade, nothing worth a raid.`);
      if (q.visitor) lines.push('A party is ashore at their camp.');
      acts.push([explored ? 'Explore their camp: your people have been' : `Explore their camp: a party of 6 goes ashore, unarmed, for ${TRIBE.explore} s. They may give you gifts, or drive it off${v?.raided ? ' (likelier now word of your raid is about)' : ''}`, !explored]);
      return { title: cap(q.name), kind: `${q.noun || 'Tribe'} · ${far(q.x, q.y, landRange)}`, lines, acts, hint: `Come within hail and heave to (under ${Math.round(landSpeed * KN)} kn) to send a party.` };
    }
    if (settled) {
      lines.push(q.kind === 'town' ? 'A market town: a yard, taverns, men looking for a ship.' : 'A fishing village: a few boats, no men to spare and no yard, but it trades.');
      if (sacked) lines.push('Burned out. There is nobody left.');
      else if (q.raider) lines.push('A landing party is fighting in the streets.');
      else if (remembers) lines.push('They remember your last visit, and will not deal with you.');
      else if (unwelcome) lines.push(`Word of what you did at ${v.raided} has reached them: they will not deal with you.`);
      else if (q.wants?.length) lines.push(`Short of ${q.wants.map((id) => ITEMS[id]?.name.toLowerCase()).join(', ')}.`);
      else if (q.visitor) lines.push('A party is ashore, looking about.');
      if (!sacked) {
        const m = MARKETS[q.kind];
        acts.push([`Trade: sell goods for coin from their strongbox (about ${Math.round(q.loot)}), buy stores${m.hire ? `, hire men (${m.hire} gold each, ${q.people} willing), have the yard patch the hull to ${m.patchTo}% (slowly, ${m.patch} gold a point)` : ''}`, !unwelcome && !q.raider]);
        acts.push([explored ? 'Explore inland: your people have seen it all' : `Explore inland: a party of 6 goes ashore for ${m.explore} s`, !unwelcome && !explored && !q.raider]);
        acts.push([`Raid (H): what is in their strongbox, but they fight, and no village or town on this coast will deal with you after`, !q.raider]);
      }
    } else {
      const walls = q.walls === 'laterite' ? 'red stone' : q.walls;
      if (sacked) lines.push('Its walls are broken and its stores carried off.');
      else if (q.hp > 0) lines.push(`${k.guns} guns behind ${walls} walls, reaching ${miles(k.range)}. Walls ${Math.round(q.hp / q.hpMax * 100)}%.`);
      else lines.push(`Its guns are silent. About ${q.loot} plunder${q.people ? ` and ${q.people} prisoners` : ''} inside.`);
      if (!sacked) {
        acts.push(['Batter the walls from the water', q.hp > 0]);
        acts.push([q.hp > 0 ? 'Storm it with a landing party, once its guns are silent' : `Storm it with a landing party (H) · ${k.storm} s`, q.hp <= 0 && !q.raider]);
      }
    }
    return { title: q.name, kind: `${cap(q.kind === 'outpost' ? 'outpost' : q.kind)} · ${far(q.x, q.y, landRange)}`, lines, acts, hint: !sacked ? `Come within hail and heave to (under ${Math.round(landSpeed * KN)} kn) to deal with it.` : '' };
  }
  if (hit.kind === 'crate') {
    // cargo with goods in it is searched once she is close and hove to (a click starts it); what is in it is known only once
    // she has searched it, and each thing is then dragged into her hold in the ledger. Loose cargo is hauled aboard by sailing over it.
    const loot = profile?.nearbyLoot?.find((l) => l.id === q.id);
    if (loot) {
      const slow = me && Math.abs(me.speed) <= LOOT_SPEED, kind = `Floating cargo · ${far(q.x, q.y, LOOT_REACH)}`, title = `${loot.source} cargo`;
      if (loot.searched) {
        const goods = Object.entries(loot.items || {}).filter(([, n]) => n > 0).map(([id, n]) => `${n > 1 ? n + ' × ' : ''}${ITEMS[id]?.name || id}`);
        return { title, kind, lines: [goods.join(' · ') || 'Nothing left in it.'], acts: [['Open the ledger (I) to drag it into your hold', true]] };
      }
      if (loot.left != null) return { title, kind, lines: ['Searching it…'], progress: true, acts: [['Stay hove to beside it', true]] };
      return { title, kind, lines: ['Goods adrift where a ship went down. Search it to see what is in it.'],
        acts: [[slow ? `Click to search it (${SEARCH_TIME} s)` : 'Heave to, then click to search it', slow]],
        hint: slow ? '' : `Slow her to under ${Math.round(LOOT_SPEED * KN)} kn.` };
    }
    const d = off(q.x, q.y);
    return { title: 'Floating cargo', kind: d <= LOOT_REACH ? 'Loose cargo · within reach' : `Floating cargo · ${miles(d)} off`,
      lines: [d <= LOOT_REACH ? 'Barrels and bales adrift: sail over them to haul them aboard.' : 'Something adrift. Come closer to see what it is.'],
      acts: [[d <= LOOT_REACH ? 'Sail over it to take it in' : 'Sail closer', true]] };
  }
  if (hit.kind === 'wreck') {
    const cls = (CLASSES[q.cls]?.name || 'ship').toLowerCase();
    const lines = [`The ${q.name}, ${/^[aeiou]/.test(cls) ? 'an' : 'a'} ${cls}, abandoned and riding low.`];
    if (v?.task?.kind === 'salvage' && v.task.id === q.id) lines.push(`Your boats are at her: ${v.task.left} s to go.`);
    else if (q.busy) lines.push('Another crew is picking her over.');
    return { title: 'Derelict', kind: `Wreck · ${far(q.x, q.y, 120)}`, lines,
      acts: [[q.emptied ? 'Picked clean: nothing left aboard' : 'Salvage: send the boats across for her cargo and gold', !q.emptied && !q.busy]],
      hint: q.emptied ? '' : `Come alongside and heave to (under ${Math.round(WRECK_SPEED * KN)} kn).` };
  }
  if (hit.kind === 'castaways') {
    const left = Math.max(0, Math.round(q.left || 0));
    return { title: 'Castaways', kind: `${q.n} in the water · ${far(q.x, q.y, 46)}`,
      lines: [`${q.from ? `Survivors of the ${q.from}` : 'Survivors of a wreck'}, on a raft of planks.`, left ? `They won't last much more than ${left} s.` : ''],
      acts: [[`Pick them up: they will sign on${ship && ship.crew >= ship.crewMax ? ' (but she has all the hands she can berth)' : ''}`, true]],
      hint: `Sail right up to them, slowly (under ${Math.round(CAST_SPEED * KN)} kn).` };
  }
  if (hit.kind === 'hamlet') {
    const lines = q.kind === 'ruin' ? ['The tumbled walls of an old watchtower, long abandoned.']
      : q.kind === 'farm' ? ['A farmhouse and its fields, far from the shore.'] : ['A few houses round a well, far from the shore.'];
    return { title: q.name, kind: 'Inland', lines, acts: [['Out of reach from the sea: nothing to do here', false]] };
  }
  if (hit.kind === 'edge') {
    if (q.closed) return { title: q.name, kind: `Way out, closed · ${far(q.x, q.y, q.r)}`, lines: ['The navy lies across it: no getting off the chart this way.'],
      acts: [['Closed: make for a way out that is still open', false]] };
    const soon = closesIn(q);
    return { title: q.name, kind: `Way out · ${far(q.x, q.y, q.r)}`, lines: ['A way off the chart.', soon !== null ? `The navy is coming down on it: it closes in ${Math.floor(soon / 60)}:${String(soon % 60).padStart(2, '0')}.` : ''],
      acts: [['Leave: hold her inside the ring for 10 s, and she is clear with all she carries', true]] };
  }
  return null;
}

/** A card as html, for the hover panel. */
export function poiCard(c, esc) {
  let html = `<h3>${esc(c.title)}</h3><small>${esc(c.kind)}</small>`;
  for (const l of c.lines) if (l) html += `<p>${esc(l)}</p>`;
  if (c.progress) html += '<div class="search-bar"><i></i></div>';   // a search under way: its fill is set every frame (src/main.js, searching)
  if (c.acts.length) html += `<ul>${c.acts.map(([l, ok]) => `<li class="${ok ? 'ok' : 'no'}">${esc(l)}</li>`).join('')}</ul>`;
  if (c.hint) html += `<p class="hint">${esc(c.hint)}</p>`;
  return html;
}
