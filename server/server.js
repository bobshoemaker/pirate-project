/**
 * The game server: one shared Caribbean for everyone who connects.
 *
 *   npm install && npm start          then open http://localhost:8080
 *
 * It serves the game's files, runs the World (src/sim/world.js) at 30 steps a
 * second, and talks to each browser over a WebSocket at /ws. Captains' profiles
 * the ports' allegiances and captains' bases are kept in server/data/ as JSON, saved every
 * half minute and on shutdown.
 *
 * Captains who sail out on a voyage (src/sim/voyage.js) connect to /ws?voyage=<map id> and
 * are put in that map's open sitting, or a new one: each sitting is its own World, run on the
 * same clock, and let go once it is over and empty. /voyages tells the picker what's open.
 *
 * Environment: PORT (default 8080), DATA_DIR (default server/data), START_PORT (a port id where
 * every new captain starts, for testing; otherwise each starts at a free port at random),
 * NO_DEBUG=1 (refuse debug orders such as spawning an enemy ship).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { World } from '../src/sim/world.js';
import { Host } from '../src/sim/host.js';
import { Voyage } from '../src/sim/voyage.js';
import { MAPS, MAP_BY_ID, mapFrame } from '../src/sim/maps.js';
import { Chart } from '../src/sim/chart.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'server', 'data'));
const PORT = Number(process.env.PORT) || 8080;
fs.mkdirSync(DATA, { recursive: true });

// ---------------------------------------------------------------------------
// Persistence: plain JSON files, written whole and swapped in atomically.
// Good for a prototype; a real launch wants a database here.
// ---------------------------------------------------------------------------
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { return fallback; }
}
function writeJson(name, value) {
  const file = path.join(DATA, name), tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

const profiles = readJson('profiles.json', {});
const store = {
  load: (token) => (profiles[token] ? structuredClone(profiles[token]) : null),
  save: (token, profile) => { profiles[token] = structuredClone(profile); },
  token: () => crypto.randomBytes(16).toString('hex'),
};

const t0 = Date.now();
const world = new World({ saved: readJson('world.json', null), startPort: process.env.START_PORT, buildScale: Number(process.env.BUILD_SCALE) || 1, debug: process.env.NO_DEBUG !== '1' });
const host = new Host(world, store);
console.log(`World ready in ${Date.now() - t0} ms: ${world.ships.size} ships, ${world.ports.length} ports`);

// ---------------------------------------------------------------------------
// Voyages: a sitting of each map that captains are sent to while it has room
// ---------------------------------------------------------------------------
const MAP_POLYS = Object.fromEntries(await Promise.all(MAPS.map(async (m) => [m.id, (await import(`../assets/maps/${m.id}.js`)).default])));
const voyages = new Map();         // id -> { id, map, world, host, empty }
let nextVoyage = 1;

/** The open sitting of a map with room for another captain, or a new one. */
const charts = new Map();      // map id -> its Chart
function voyageFor(map) {
  for (const v of voyages.values()) if (v.map === map && v.world.joinable() && v.host.sessions.size < v.world.size.captains) return v;
  // a map's chart takes a moment to work out, so each is worked out once and shared by its sittings
  const chart = charts.get(map) || charts.set(map, new Chart(MAP_POLYS[map], mapFrame(MAP_BY_ID[map]))).get(map);
  const world = new Voyage(map, MAP_POLYS[map], { chart, debug: process.env.NO_DEBUG !== '1' });
  const v = { id: nextVoyage++, map, world, host: new Host(world, store), empty: 0 };
  voyages.set(v.id, v);
  console.log(`Voyage ${v.id} to ${world.map.name} set out`);
  return v;
}

/** What the picker shows: each map, and how many captains are in its open sitting. */
function voyageList() {
  return MAPS.map((m) => {
    const open = [...voyages.values()].find((v) => v.map === m.id && v.world.joinable());
    return { id: m.id, captains: open ? open.host.sessions.size : 0, left: open ? Math.round(open.world.endsAt - open.world.t) : null };
  });
}

function save() {
  host.saveAll();
  writeJson('profiles.json', profiles);
  writeJson('world.json', world.save());
}

// ---------------------------------------------------------------------------
// Static files: only the game's own folders.
// ---------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css', '.mp3': 'audio/mpeg' };
const SERVED = ['index.html', 'src/', 'assets/'];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  if (url.pathname === '/regions') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(world.regionCounts())); return; }
  if (url.pathname === '/opening') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(world.openingInfo())); return; }
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, players: world.players.size, ships: world.ships.size, voyages: voyages.size })); return; }
  if (url.pathname === '/voyages') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(voyageList())); return; }
  const file = path.resolve(ROOT, rel);
  rel = path.relative(ROOT, file).split(path.sep).join('/');
  if (!SERVED.some((p) => (p.endsWith('/') ? rel.startsWith(p) : rel === p)) || rel.includes('..')) { res.writeHead(404); res.end('Not found'); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});

// ---------------------------------------------------------------------------
// WebSockets
// ---------------------------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
wss.on('connection', (ws, req) => {
  const map = new URL(req.url, 'http://x').searchParams.get('voyage');
  const into = map && MAP_BY_ID[map] ? voyageFor(map).host : host;
  const session = into.open((data) => {
    if (ws.readyState !== ws.OPEN) return;
    // a browser too slow to keep up is dropped rather than buffered without end
    if (ws.bufferedAmount > 2 * 1024 * 1024) { ws.terminate(); return; }
    ws.send(data);
  });
  ws.on('message', (data, binary) => session.receive(binary ? data : data.toString()));
  ws.on('close', () => session.close());
  ws.on('error', () => session.close());
});

// ---------------------------------------------------------------------------
// The clock
// ---------------------------------------------------------------------------
let last = process.hrtime.bigint();
let slowest = 0;
setInterval(() => {
  const now = process.hrtime.bigint();
  const real = Number(now - last) / 1e9;
  last = now;
  const a = performance.now();
  host.advance(real);
  for (const v of voyages.values()) {
    v.host.advance(real);
    // let a sitting go once it's over and everyone has left, or when it's been empty a while
    v.empty = v.host.sessions.size ? 0 : v.empty + real;
    if (v.empty > 30 || (v.world.finished() && !v.host.sessions.size)) { voyages.delete(v.id); console.log(`Voyage ${v.id} to ${v.world.map.name} is over`); }
  }
  slowest = Math.max(slowest, performance.now() - a);
}, 1000 / 60);

setInterval(() => {
  save();
  console.log(`${new Date().toISOString()} players ${world.players.size}, ships ${world.ships.size}, voyages ${voyages.size}, slowest step ${slowest.toFixed(1)} ms`);
  for (const v of voyages.values()) v.host.saveAll();
  slowest = 0;
}, 30000);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { save(); console.log('Saved. Fair winds.'); process.exit(0); });
}

server.listen(PORT, () => console.log(`Serving the Caribbean on http://localhost:${PORT}`));
