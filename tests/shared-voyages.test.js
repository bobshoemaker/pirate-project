import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { Sittings } from '../server/sittings.js';
import { throwaway } from '../server/throwaway.js';
import { Accounts } from '../server/accounts.js';
import { Throttle } from '../server/signups.js';

/** A stand-in for a Voyage: room for `captains`, open while young (as Voyage.joinable). */
const fakeWorld = (captains = 2) => ({
  players: new Map(), t: 0, young: true,
  joinable() { return this.young && [...this.players.values()].filter((p) => !p.voyage?.done).length < captains; },
});
const sail = (v, token) => v.world.players.set(token, { voyage: { done: null } });

test('sittings: captains of one pool share a map\'s open sitting until it is full or too far gone', () => {
  const s = new Sittings(() => ({ world: fakeWorld(2), host: {} }));
  const a = s.join('strait', 'open', 'a'); sail(a.sitting, 'a');
  const b = s.join('strait', 'open', 'b'); sail(b.sitting, 'b');
  assert.equal(a.fresh, true); assert.equal(b.fresh, false); assert.equal(b.sitting, a.sitting, 'the second captain joins the first');
  const c = s.join('strait', 'open', 'c'); sail(c.sitting, 'c');
  assert.equal(c.fresh, true, 'full: a new one opens');
  c.sitting.world.young = false;
  assert.equal(s.join('strait', 'open', 'd').fresh, true, 'too far gone to join');
  assert.equal(s.join('sound', 'open', 'e').sitting.map, 'sound', 'another map, another sitting');
  assert.equal(Sittings.out(a.sitting), 2);
  a.sitting.world.players.get('a').voyage.done = 'escaped';
  assert.equal(Sittings.out(a.sitting), 1, 'a captain who got out is no longer counted');
});

test('sittings: beginners sail apart from the rest, a guest always alone, and nobody twice in one sitting', () => {
  const s = new Sittings(() => ({ world: fakeWorld(6), host: {} }));
  const vet = s.join('strait', 'open', 'v').sitting; sail(vet, 'v');
  const rookie = s.join('strait', 'beginner', 'r').sitting; sail(rookie, 'r');
  assert.notEqual(rookie, vet, 'beginners are not put with veterans');
  assert.equal(s.join('strait', 'beginner', 'r2').sitting, rookie, 'but with each other');
  const g1 = s.join('strait', null, 'g1'), g2 = s.join('strait', null, 'g2');
  assert.equal(g1.fresh && g2.fresh, true, 'each guest gets a sitting of their own');
  assert.equal(s.open('strait', null, 'g3'), null, 'and a guest is never offered one to join');
  // a captain who got out early and sets out again for the same sea starts a new sitting
  vet.world.players.get('v').voyage.done = 'escaped';
  const again = s.join('strait', 'open', 'v');
  assert.notEqual(again.sitting, vet);
  assert.equal(s.open('strait', 'open', 'x'), vet, 'which others are still sent to first');
});

test('accounts: no new account at a throwaway email service; one already made still signs in', () => {
  assert.equal(throwaway('anne@mailinator.com'), true);
  assert.equal(throwaway('anne@eu.mailinator.com'), true, 'its subdomains too');
  assert.equal(throwaway('anne@gmail.com'), false);
  assert.equal(throwaway('anne@notmailinator.com'), false, 'a name that only ends the same is not one');
  const a = new Accounts();
  assert.equal(a.requestCode('anne@yopmail.com').error, 'throwaway');
  assert.equal(a.requestCode('anne@example.com').ok, true);
  const old = new Accounts({ accounts: { x: { id: 'x', email: 'ben@yopmail.com', profile: 'f'.repeat(32), created: '2026-01-01T00:00:00Z' } } });
  assert.equal(old.requestCode('ben@yopmail.com').ok, true, 'an account made before the rule keeps working');
  // the server's cap on new accounts from one address looks without counting
  const t = new Throttle(2, 1000);
  assert.equal(t.full('ip', 0), false); t.allow('ip', 0); t.allow('ip', 0);
  assert.equal(t.full('ip', 10), true); assert.equal(t.full('ip', 2000), false, 'and lets go after the day');
});

test('server: signed-in captains share a voyage; a guest sails alone; new accounts are capped', async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'pirate-shared-test-'));
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise((r) => listener.close(r));
  const env = { ...process.env, PORT: String(port), DATA_DIR: data, NO_DEBUG: '1', CODE_GAP_MS: '1', NEW_ACCOUNTS: '2' };
  delete env.RESEND_API_KEY;
  const child = spawn(process.execPath, ['server/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const sockets = []; let log = '', out = '';
  child.stderr.on('data', (d) => { log += d; }); child.stdout.on('data', (d) => { out += d; });
  t.after(async () => { for (const ws of sockets) ws.close(); if (child.exitCode === null) { const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGTERM'); await gone; } await rm(data, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Startup timeout ' + log)), 15000); child.stdout.on('data', (d) => { if (String(d).includes('Serving')) { clearTimeout(timer); resolve(); } }); });
  const base = `http://127.0.0.1:${port}`;
  const call = async (route, body) => {
    const res = await fetch(base + '/account' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  const codeFor = async (email) => {
    for (let i = 0; i < 100; i++) { const m = [...out.matchAll(new RegExp(`To ${email.replace('.', '\\.')}: (\\d{6})`, 'g'))].pop(); if (m) { out = out.replace(m[0], ''); return m[1]; } await new Promise((r) => setTimeout(r, 20)); }
    throw Error('no code printed ' + out);
  };
  const signUp = async (email) => {
    assert.equal((await call('/code', { email })).ok, true);
    const r = await call('/verify', { email, code: await codeFor(email) });
    assert.equal(r.ok, true); assert.equal(r.created, true);
    return r.session;
  };
  async function connect(hello, map) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${map ? '?voyage=' + map : ''}`); sockets.push(ws); const messages = [];
    ws.on('message', (d, binary) => { if (!binary) messages.push(JSON.parse(d)); });
    await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
    ws.send(JSON.stringify({ t: 'hello', name: 'Shared QA', ...hello }));
    const wait = async (pred) => { for (let i = 0; i < 250; i++) { const m = messages.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } throw Error('Missing message ' + log); };
    return { ws, wait, messages };
  }
  const health = async () => (await fetch(base + '/healthz')).json();
  const seas = async (session) => (await fetch(base + '/voyages', { headers: session ? { authorization: 'Bearer ' + session } : {} })).json();

  const anne = await signUp('anne@example.com'), ben = await signUp('ben@example.com');
  // a third new account from the same address in a day is refused before any code is sent; a throwaway one at once
  assert.deepEqual(await call('/code', { email: 'cat@example.com' }), { status: 429, ok: false, error: 'tooMany' });
  assert.equal((await call('/code', { email: 'anne@example.com' })).ok, true, 'signing in to one already made is not');
  await codeFor('anne@example.com');

  const guestSeas = await seas(null);
  assert.equal(guestSeas.shared, false); assert.equal(guestSeas.maps.length, 6); assert.equal(guestSeas.maps[0].captains, 0);
  const a = await connect({ session: anne }, 'strait');
  const wa = await a.wait((m) => m.t === 'welcome');
  const before = await seas(ben);
  assert.equal(before.shared, true); assert.equal(before.pool, 'beginner');
  const strait = before.maps.find((m) => m.id === 'strait');
  assert.equal(strait.captains, 1); assert.equal(strait.room, 4); assert.ok(strait.left > 0);
  const b = await connect({ session: ben }, 'strait');
  const wb = await b.wait((m) => m.t === 'welcome');
  assert.equal((await health()).voyages, 1, 'both in one sitting');
  assert.notEqual(wa.player, wb.player);
  // a guest bound for the same sea sails alone
  const g = await connect({}, 'strait');
  await g.wait((m) => m.t === 'welcome');
  assert.equal((await health()).voyages, 2, 'the guest has a sitting of their own');
  assert.equal((await seas(anne)).maps.find((m) => m.id === 'strait').captains, 0, 'anne is already in the open one: a new one for her');
  assert.equal(log, '');
});
