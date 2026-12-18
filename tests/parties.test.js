// Parties: friends who sail into the same voyage, can't harm each other and see each other on the chart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { Parties, PARTY_MAX, CODE_LENGTH, cleanCode } from '../server/parties.js';
import { Sittings } from '../server/sittings.js';
import { Voyage } from '../src/sim/voyage.js';
import { DT } from '../src/sim/ship.js';
import { AMMO } from '../src/damage.js';
import polys from '../assets/maps/strait.js';

test('parties: a code to give friends, up to four, one party at a time, and the lead passed on', () => {
  const ps = new Parties();
  const { party } = ps.create('anne');
  assert.match(party.code, new RegExp(`^[A-Z2-9]{${CODE_LENGTH}}$`));
  assert.doesNotMatch(party.code, /[IL0O1]/, 'no letters that are easily mistaken');
  assert.equal(ps.join(' ' + party.code.toLowerCase().slice(0, 3) + '-' + party.code.slice(3) + ' ', 'ben').ok, true, 'typed loosely, it still works');
  assert.equal(cleanCode('ab c-d'), 'ABCD');
  assert.equal(ps.join('ZZZZZZ', 'cat').error, 'noParty');
  ps.join(party.code, 'cat'); ps.join(party.code, 'dan');
  assert.equal(party.members.length, PARTY_MAX);
  assert.equal(ps.join(party.code, 'eve').error, 'full');
  assert.equal(ps.remove('ben', 'cat').error, 'notLeader', 'only the leader removes');
  assert.equal(ps.remove('anne', 'cat').ok, true);
  assert.equal(ps.of('cat'), null);
  // starting another party leaves this one; the lead passes to the longest-standing member
  ps.create('anne');
  assert.equal(party.leader, 'ben');
  assert.deepEqual(party.members, ['ben', 'dan']);
  // joining another leaves this one; left empty, its code is gone
  const other = ps.of('anne');
  ps.join(other.code, 'ben'); ps.join(other.code, 'dan');
  assert.equal(ps.join(party.code, 'eve').error, 'noParty');
  assert.deepEqual(other.members, ['anne', 'ben', 'dan']);
});

/** A stand-in for a sitting: a world with room for `captains`, and a host that knows who is aboard. */
const fakeSitting = (captains = 2) => ({
  world: { players: new Map(), young: true, joinable(extra = 0) { return this.young && [...this.players.values()].filter((p) => !p.voyage?.done).length < captains + extra; } },
  host: { sessions: new Set(), away: [], awayFor(t) { return this.away.includes(t) ? {} : null; } },
});
const aboard = (v, token) => { const player = { voyage: { done: null } }; v.world.players.set(token, player); v.host.sessions.add({ token, player }); return player; };

test('sittings: a captain follows a party mate out to that sea, past its usual number, while it is young', () => {
  const s = new Sittings(() => fakeSitting(2));
  const first = s.join('strait', 'open', 'anne').sitting; aboard(first, 'anne');
  aboard(s.join('strait', 'open', 'x').sitting, 'x');                       // a stranger fills it
  assert.equal(s.join('strait', 'open', 'y').fresh, true, 'full for strangers');
  const ben = s.join('strait', 'beginner', 'ben', { mates: ['anne'], extra: PARTY_MAX - 1 });
  assert.equal(ben.sitting, first, 'but her party follows her in, whatever its pool'); assert.equal(ben.followed, true);
  assert.equal(s.join('sound', 'open', 'cat', { mates: ['anne'], extra: 3 }).followed, false, 'another sea: no one to follow');
  // she is away, her ship held: still out there to follow
  first.host.sessions.clear(); first.host.away.push('anne');
  assert.equal(s.join('strait', 'open', 'dan', { mates: ['anne'], extra: 3 }).sitting, first);
  // too far gone, or she is out of it: a sitting of their own
  first.world.young = false;
  assert.equal(s.join('strait', 'open', 'eve', { mates: ['anne'], extra: 3 }).followed, false);
});

const quiet = { npcs: { trader: 0, navy: 0, raider: 0 } };
const place = (s, x, y) => { s.x = x; s.y = y; s.speed = 0; s.sail = 0; s.heading = 0; };
/** A ball fired by `from` that has just come to `at`'s side, low enough to hole her. */
const ballAt = (w, from, at) => w.balls.push({ id: w.nextBall++, x: at.x, y: at.y, z: 1, x0: from.x, y0: from.y, vx: 1, vy: 0, vz: 0, from, ammo: AMMO.round, kind: 'round', power: 1 });

test('allied: shot, bursts and rams spare a party mate, and her prizes; anyone else is hit as before', () => {
  const w = new Voyage('strait', polys, { ...quiet, debug: true });
  const [a, b, c] = ['Anne', 'Ben', 'Cat'].map((name) => w.join({ name, gold: 100 }));
  a.party = b.party = 7; c.party = 8;
  place(a.ship, 3000, 3000); place(b.ship, 3300, 3000); place(c.ship, 3600, 3000);
  w.tick();      // the ships' grid knows where they are now
  assert.equal(w.allied(a.ship, b.ship), true);
  assert.equal(w.allied(a.ship, c.ship), false);
  assert.equal(w.allied(a.ship, { owner: null }), false, 'an NPC is nobody\'s mate');
  ballAt(w, a.ship, b.ship); w.updateBalls(DT);
  assert.equal(b.ship.hull, 100, 'her shot flies past her mate');
  assert.equal(w.engaged(b.ship), false, 'and starts no fight');
  ballAt(w, a.ship, c.ship); w.updateBalls(DT);
  assert.ok(c.ship.hull < 100, 'another party\'s ship is hit');
  const before = b.ship.hull;
  w.burst({ from: a.ship, power: 1 }, b.ship.x, b.ship.y, b.ship);
  assert.equal(b.ship.hull, before, 'a bomb bursting on her mate\'s deck does nothing');
  w.rammed(b.ship, a.ship, 10, 'side', 0, a.ship);
  assert.equal(b.ship.hull, before, 'nor does running into her');
  // a prize of her mate's is her mate's
  const prize = { prizeOf: b.id, owner: null };
  assert.equal(w.allied(a.ship, prize), true);
  // each sees the other on the chart, wherever she is; not the other party
  const mates = w.me(a).voyage.party;
  assert.deepEqual(mates.map((m) => m.name), ['Ben']);
  assert.deepEqual([mates[0].x, mates[0].y, mates[0].ship], [3300, 3000, b.ship.id]);
  assert.deepEqual(w.me(c).voyage.party, []);
});

test('server: friends in a party sail into one voyage; their party is on their chart; a guest is refused a party', async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'pirate-party-test-'));
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise((r) => listener.close(r));
  const env = { ...process.env, PORT: String(port), DATA_DIR: data, NO_DEBUG: '1', CODE_GAP_MS: '1' };
  delete env.RESEND_API_KEY;
  const child = spawn(process.execPath, ['server/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const sockets = []; let log = '', out = '';
  child.stderr.on('data', (d) => { log += d; }); child.stdout.on('data', (d) => { out += d; });
  t.after(async () => { for (const ws of sockets) ws.close(); if (child.exitCode === null) { const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGTERM'); await gone; } await rm(data, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Startup timeout ' + log)), 15000); child.stdout.on('data', (d) => { if (String(d).includes('Serving')) { clearTimeout(timer); resolve(); } }); });
  const base = `http://127.0.0.1:${port}`;
  const call = async (route, body, session) => {
    const res = await fetch(base + route, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(session ? { authorization: 'Bearer ' + session } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  const codeFor = async (email) => {
    for (let i = 0; i < 100; i++) { const m = [...out.matchAll(new RegExp(`To ${email.replace('.', '\\.')}: (\\d{6})`, 'g'))].pop(); if (m) { out = out.replace(m[0], ''); return m[1]; } await new Promise((r) => setTimeout(r, 20)); }
    throw Error('no code printed ' + out);
  };
  const signUp = async (email) => {
    await call('/account/code', { email });
    return (await call('/account/verify', { email, code: await codeFor(email) })).session;
  };
  async function connect(hello, map) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws${map ? '?voyage=' + map : ''}`); sockets.push(ws); const messages = [];
    ws.on('message', (d, binary) => { if (!binary) messages.push(JSON.parse(d)); });
    await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
    ws.send(JSON.stringify({ t: 'hello', ...hello }));
    const wait = async (pred) => { for (let i = 0; i < 250; i++) { const m = messages.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } throw Error('Missing message ' + log); };
    return { ws, wait, messages };
  }
  const health = async () => (await fetch(base + '/healthz')).json();

  assert.deepEqual(await call('/party'), { status: 403, ok: false, error: 'account' }, 'a guest has no party');
  const anne = await signUp('anne@example.com'), ben = await signUp('ben@example.com'), cat = await signUp('cat@example.com');
  assert.equal((await call('/party', undefined, anne)).party, null);
  const made = await call('/party/new', {}, anne);
  assert.equal(made.party.leader, true); assert.equal(made.party.members.length, 1);
  assert.equal((await call('/party/join', { code: 'nope' }, ben)).error, 'noParty');
  const joined = await call('/party/join', { code: made.party.code.toLowerCase() }, ben);
  assert.equal(joined.party.leader, false); assert.equal(joined.party.members.length, 2);
  // Anne puts to sea; the party sees where she is
  const a = await connect({ session: anne, name: 'Anne' }, 'strait');
  await a.wait((m) => m.t === 'welcome');
  const seen = (await call('/party', undefined, ben)).party.members.find((m) => !m.me);
  assert.equal(seen.name, 'Anne'); assert.equal(seen.at, 'sea'); assert.equal(seen.map, 'strait'); assert.equal(seen.follow, true);
  const chart = await call('/voyages', undefined, ben);
  assert.deepEqual(chart.maps.find((m) => m.id === 'strait').mates, ['Anne']);
  // Cat, not in the party, has her own sitting
  const c = await connect({ session: cat, name: 'Cat' }, 'sound');
  await c.wait((m) => m.t === 'welcome');
  // Ben follows Anne out: one sitting for the strait, and each has the other on the chart
  const b = await connect({ session: ben, name: 'Ben' }, 'strait');
  await b.wait((m) => m.t === 'welcome');
  assert.equal((await health()).voyages, 2);
  const sa = await a.wait((m) => m.t === 's' && m.me.voyage?.party?.length);
  assert.equal(sa.me.voyage.party[0].name, 'Ben');
  // the leader removes Ben; a party of one stays Anne's
  const removed = await call('/party/remove', { id: joined.party.members.find((m) => m.me).id }, anne);
  assert.equal(removed.party.members.length, 1);
  assert.equal((await call('/party', undefined, ben)).party, null);
  assert.equal(log, '');
});
