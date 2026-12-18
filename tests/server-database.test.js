import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';

/** The real server on a free port in a data folder; stop() shuts it down the way a host would (SIGTERM). */
async function serve(data, env = {}) {
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r));
  const port = listener.address().port; await new Promise((r) => listener.close(r));
  const child = spawn(process.execPath, ['server/server.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: data, NO_DEBUG: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', log = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { log += d; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Startup timeout ' + log)), 15000);
    child.stdout.on('data', () => { if (out.includes('Serving')) { clearTimeout(timer); resolve(); } });
    child.once('error', reject);
  });
  const stop = async () => { child.kill('SIGTERM'); await new Promise((r) => child.once('exit', r)); };
  return { port, stop, out: () => out, log: () => log };
}

async function captain(port, hello) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); const messages = [];
  ws.on('message', (d, binary) => { if (!binary) messages.push(JSON.parse(d)); });
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  ws.send(JSON.stringify({ t: 'hello', ...hello }));
  for (let i = 0; i < 300; i++) { const m = messages.find((x) => x.t === 'welcome'); if (m) { ws.close(); return m; } await new Promise((r) => setTimeout(r, 20)); }
  throw Error('no welcome');
}

test('server: a captain is still there after the server restarts, and old JSON saves are brought in', async () => {
  const data = await mkdtemp(join(tmpdir(), 'pirate-db-server-'));
  try {
    // a folder from before the database: an old captain in profiles.json
    await writeFile(join(data, 'profiles.json'), JSON.stringify({ ['a'.repeat(32)]: { name: 'Old Salt' } }));
    let s = await serve(data);
    assert.match(s.out(), /Brought the old saves into the database: profiles\.json/);
    assert.equal((await captain(s.port, { token: 'a'.repeat(32), name: 'Old Salt' })).token, 'a'.repeat(32), 'the old captain is known');
    const fresh = await captain(s.port, { name: 'New Hand' });
    await new Promise((r) => setTimeout(r, 200));
    await s.stop();
    assert.equal(s.log(), '');
    const files = await readdir(data);
    assert.ok(files.includes('pirate.db') && files.includes('profiles.json.imported') && !files.includes('profiles.json'));
    assert.ok((await readdir(join(data, 'backups'))).some((f) => f.endsWith('.db')), 'a daily backup was made');

    s = await serve(data);
    assert.doesNotMatch(s.out(), /Brought the old saves/);
    assert.equal((await captain(s.port, { token: fresh.token, name: 'New Hand' })).token, fresh.token, 'the new captain survived the restart');
    assert.equal((await captain(s.port, { token: 'a'.repeat(32), name: 'Old Salt' })).token, 'a'.repeat(32));
    await s.stop();
    assert.equal(s.log(), '');
  } finally { await rm(data, { recursive: true, force: true }); }
});

test('server: PRODUCTION=1 refuses debug orders and says so as it starts', async () => {
  const data = await mkdtemp(join(tmpdir(), 'pirate-db-server-'));
  try {
    const s = await serve(data, { NO_DEBUG: '', PRODUCTION: '1' });
    assert.match(s.out(), /production: debug orders refused/);
    await s.stop();
  } finally { await rm(data, { recursive: true, force: true }); }
});
