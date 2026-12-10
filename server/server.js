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
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, players: world.players.size, ships: world.ships.size })); return; }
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
wss.on('connection', (ws) => {
  const session = host.open((data) => {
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
  slowest = Math.max(slowest, performance.now() - a);
}, 1000 / 60);

setInterval(() => {
  save();
  console.log(`${new Date().toISOString()} players ${world.players.size}, ships ${world.ships.size}, slowest step ${slowest.toFixed(1)} ms`);
  slowest = 0;
}, 30000);

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { save(); console.log('Saved. Fair winds.'); process.exit(0); });
}

server.listen(PORT, () => console.log(`Serving the Caribbean on http://localhost:${PORT}`));
