/**
 * The game server: a private cove on the Caribbean for each captain (home only: nobody sails
 * there, see World's freeRoam), and private map voyages they put to sea on from it.
 *
 *   npm install && npm start          then open http://localhost:8080
 *
 * It serves the game's files, runs the World (src/sim/world.js) at 30 steps a
 * second, and talks to each browser over a WebSocket at /ws. Captains' profiles
 * the ports' allegiances and captains' bases are kept in one SQLite database, server/data/pirate.db
 * (server/db.js): each captain is written the moment they are saved, the rest every half minute and on shutdown.
 * A copy of the database is kept each day in server/data/backups/ (the newest BACKUP_KEEP, 14 by default).
 *
 * Captains who sail out on a voyage (src/sim/voyage.js) connect to /ws?voyage=<map id> and are sent to a sitting
 * (server/sittings.js): a captain logged in to an account joins the map's open one for their pool (beginners apart),
 * a guest gets one of their own. Each sitting is its own World, run on the same clock, and let go once it is over
 * and empty. /voyages tells the voyage chart who would sail with the captain asking.
 *
 * Environment: PORT (default 8080), DATA_DIR (default server/data), PRODUCTION=1 (a public server: the same as
 * NO_DEBUG=1, and the server says so as it starts), START_PORT (a port id where
 * every new captain starts, for testing; otherwise each starts at a free port at random),
 * NO_DEBUG=1 (refuse debug orders such as spawning an enemy ship), TRUST_PROXY=1 (the server is behind a proxy that
 * sets X-Forwarded-For, so count sign-up tries by the address in it), NEW_ACCOUNTS (new accounts one address may make
 * in a day, 3 by default).
 *
 * It also serves the home page at /home/ (home/), whose form posts an email address to /signup; the addresses are
 * kept in the database (server/signups.js).
 *
 * Accounts (server/accounts.js) are signed in with a code emailed to the captain, at /account/... (see accountRoute
 * below); they are kept in the database. RESEND_API_KEY and MAIL_FROM send the codes through Resend
 * (server/mail.js); without them each code is printed in this console.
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
import { MAPS, MAP_BY_ID, SIZES, mapFrame } from '../src/sim/maps.js';
import { Chart } from '../src/sim/chart.js';
import { Signups, Throttle, parseBody } from './signups.js';
import { Accounts } from './accounts.js';
import { mailer, codeMail } from './mail.js';
import { buildTally, publicTally, boardFor, crownSeasons, giveHonors } from './tally.js';
import { setTallySource } from '../src/sim/sides.js';
import { Db, dailyBackup } from './db.js';
import { Sittings } from './sittings.js';
import { Parties, PARTY_MAX } from './parties.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'server', 'data'));
const PORT = Number(process.env.PORT) || 8080;
const PRODUCTION = process.env.PRODUCTION === '1';
// debug orders (spawning enemies, free gear and the like) are refused on a public server
const DEBUG = process.env.NO_DEBUG !== '1' && !PRODUCTION;
fs.mkdirSync(DATA, { recursive: true });

// ---------------------------------------------------------------------------
// Persistence: one SQLite database (server/db.js). Captains are kept in memory as well, and each is written on its
// own whenever it is saved; the shared documents (accounts, the world, the Tally, signups) are written whole.
// ---------------------------------------------------------------------------
const db = new Db(path.join(DATA, 'pirate.db'));
const imported = db.importJson(DATA);
if (imported.length) console.log(`Brought the old saves into the database: ${imported.join(', ')} (kept as .imported)`);
/** An owner's own settings file in DATA_DIR, such as tally-hidden.json: read, never written. */
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(DATA, name), 'utf8')); } catch { return fallback; }
}

const profiles = db.profiles();
/** Write one captain as they stand in memory (gone from memory: deleted). */
const persist = (token) => { if (token) db.putProfile(token, profiles[token] ?? null); };
// the Tally's seasons: the last one crowned, and season titles waiting for captains who were in play (server/tally.js)
const tallyState = db.doc('tally', { last: 0, pending: {} });
tallyState.pending ||= {};
const store = {
  load: (token) => {
    if (!profiles[token]) return null;
    const p = structuredClone(profiles[token]);
    if (giveHonors(p, tallyState.pending)) db.tx(() => { profiles[token] = structuredClone(p); persist(token); db.putDoc('tally', tallyState); });
    return p;
  },
  save: (token, profile) => { profiles[token] = structuredClone(profile); persist(token); },
  token: () => crypto.randomBytes(16).toString('hex'),
};

// ---------------------------------------------------------------------------
// Early access: the addresses people leave on the home page
// ---------------------------------------------------------------------------
const signups = new Signups(db.doc('signups', []));
const signupTries = new Throttle();
/** Who is asking: the address the request came from (or the proxy's word for it, with TRUST_PROXY=1). */
const fromOf = (req) => (process.env.TRUST_PROXY === '1' && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress || '';

function signUp(req, res) {
  const type = req.headers['content-type'] || '';
  const plain = !type.includes('application/json');        // the form sent by the browser itself, where the page's script did not run
  const reply = (code, body) => {
    if (plain) {
      const said = body.ok ? "You're on the muster roll. We'll write when there's a berth for you."
        : body.error === 'invalid' ? "That doesn't look like an email address. Go back and check it." : "That didn't go through. Go back and try again in a few minutes.";
      res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(`<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Early access</title>`
        + `<body style="margin:0;min-height:100vh;display:grid;place-content:center;gap:16px;padding:24px;background:#0f3966;color:#f3e9cf;font:16px/1.6 ui-monospace,monospace;text-align:center">`
        + `<p style="margin:0;max-width:32em">${said}</p><p style="margin:0"><a href="/home/" style="color:#deb254">Back to the home page</a></p>`);
      return;
    }
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end('POST only'); return; }
  const from = fromOf(req);
  if (!signupTries.allow(from)) { req.resume(); reply(429, { ok: false, error: 'busy' }); return; }
  let text = '', over = false;
  req.setEncoding('utf8');
  req.on('data', (d) => { if (text.length + d.length > 2048) over = true; else text += d; });
  req.on('end', () => {
    if (over) return reply(413, { ok: false, error: 'invalid' });
    const body = parseBody(text, type);
    if (body.website) return reply(200, { ok: true });       // a field no person can see: only a robot fills it in
    const did = signups.add(body.email);
    if (did === 'invalid') return reply(400, { ok: false, error: 'invalid' });
    if (did === 'full') return reply(503, { ok: false, error: 'full' });
    if (did === 'added') { db.putDoc('signups', signups.list); console.log(`Early access: ${signups.list.length} signed up`); }
    reply(200, { ok: true });      // the same answer for an address already on the list, so the form cannot tell anyone who signed up
  });
}

const t0 = Date.now();
const world = new World({ saved: db.doc('world', null), startPort: process.env.START_PORT, buildScale: Number(process.env.BUILD_SCALE) || 1, debug: DEBUG });
// Each captain owns a separate simulation; there are no cross-player raid entities.
const instances = new Map();
function instanceFor(token) {
  if (instances.has(token)) return instances.get(token);
  const privateWorld = new World({ chart: world.chart, saved: profiles[token]?.instanceWorld, debug: DEBUG, startPort: process.env.START_PORT, buildScale: Number(process.env.BUILD_SCALE) || 1 });
  const privateStore = { ...store, save: (key, profile) => {
    profile.instanceWorld = privateWorld.save();
    store.save(key, profile);
  } };
  const host = new Host(privateWorld, privateStore);
  instances.set(token, host);
  return host;
}
console.log(`World ready in ${Date.now() - t0} ms: ${world.ships.size} ships, ${world.ports.length} ports`);

// ---------------------------------------------------------------------------
// Voyages: a sitting of each map that captains are sent to while it has room
// ---------------------------------------------------------------------------
const MAP_POLYS = Object.fromEntries(await Promise.all(MAPS.map(async (m) => [m.id, (await import(`../assets/maps/${m.id}.js`)).default])));
const charts = new Map();      // map id -> its Chart
// each sitting shares only the immutable chart of its map; a map's chart takes a moment to work out, so it is worked out once
const voyages = new Sittings((map) => {
  const chart = charts.get(map) || charts.set(map, new Chart(MAP_POLYS[map], mapFrame(MAP_BY_ID[map]))).get(map);
  const world = new Voyage(map, MAP_POLYS[map], { chart, debug: DEBUG });
  return { world, host: new Host(world, store) };
});

/**
 * Who a captain shares a voyage with (server/sittings.js), for an account (or null for a guest): { pool, party, mates }.
 * A guest sails alone (pool null): shared voyages need an account, so nobody can make throwaway captains to grief
 * others. Signed in, a captain in the beginner boat sails with other beginners ('beginner'), and everyone else
 * together ('open'). A party (server/parties.js) counts as beginners only if all of it is in the beginner boat;
 * mates are the profile tokens of the others in it, whom the captain follows out to sea.
 */
const beginner = (token) => (profiles[token]?.fleet?.activeId ?? 'starter') === 'starter';
function companyOf(account) {
  if (!account) return { pool: null, party: null, mates: [] };
  const party = parties.of(account.id);
  const mates = party ? party.members.filter((id) => id !== account.id).map((id) => accounts.accounts[id]?.profile).filter(Boolean) : [];
  return { pool: [account.profile, ...mates].every(beginner) ? 'beginner' : 'open', party, mates };
}

/** Where a departure goes: after a party mate out on that sea, the map's open sitting for the captain's pool, or a new one. */
function voyageFor(map, token, account) {
  const { pool, party, mates } = companyOf(account);
  const { sitting: v, fresh, followed } = voyages.join(map, pool, token, { mates, extra: party ? PARTY_MAX - 1 : 0 });
  if (fresh) console.log(`Voyage ${v.id} to ${v.world.map.name} set out${v.pool ? ` (shared, ${v.pool})` : ' (private)'}`);
  if (followed) console.log(`A party sails together on voyage ${v.id}`);
  return { v, party: party?.id ?? null };
}

/** Where a captain (profile token) is now: at sea (on which map, how long left, whether a party mate can still follow), at home, or not playing. */
function whereIs(token) {
  for (const v of voyages.values()) if (Sittings.holds(v, token)) {
    return { at: 'sea', map: v.map, sea: v.world.map.name, left: Math.max(0, Math.round(v.world.endsAt - v.world.t)), follow: v.world.joinable(PARTY_MAX - 1) };
  }
  return { at: instances.get(token)?.sessions.size ? 'home' : 'offline' };
}

/** The voyage a captain's ship is still out on while they are away from it (Host.away), if any. */
function heldFor(token) {
  return [...voyages.values()].find((v) => v.host.awayFor(token)) || null;
}

/**
 * What the voyage chart shows, for the captain asking (their account, or null for a guest): whether they would share
 * the voyage and with whom (pool), and for each map how many captains are out in the sitting they would join (0 when
 * a new one would open), how many it holds, its seconds left, and the names of their party out there to follow.
 */
function voyageList(account) {
  const { pool, party, mates } = companyOf(account);
  const out = mates.map((t) => ({ t, where: whereIs(t), name: profiles[t]?.name || 'Captain' }));
  return {
    shared: !!pool, pool, party: !!party,
    maps: MAPS.map((m) => {
      const here = out.filter((o) => o.where.at === 'sea' && o.where.map === m.id && o.where.follow);
      const open = here.length ? voyages.follow(m.id, here.map((o) => o.t), account.profile, PARTY_MAX - 1) : voyages.open(m.id, pool, account?.profile);
      return { id: m.id, captains: open ? Sittings.out(open) : 0, room: SIZES[m.size].captains, left: open ? Math.round(open.world.endsAt - open.world.t) : null,
        mates: open && here.length ? here.map((o) => o.name) : [] };
    }),
  };
}

/** Everything in play, written as one transaction. */
function save() {
  db.tx(() => {
    for (const host of instances.values()) host.saveAll();
    for (const v of voyages.values()) v.host.saveAll();
    db.putDoc('accounts', accounts.save());
    db.putDoc('world', world.save());
  });
}

// ---------------------------------------------------------------------------
// Accounts: signed in with a code sent by email (server/accounts.js)
// ---------------------------------------------------------------------------
// CODE_GAP_MS: how long between codes for one address (tests shorten it; 30 s otherwise)
const accounts = new Accounts(db.doc('accounts', {}), process.env.CODE_GAP_MS ? { codeGap: Number(process.env.CODE_GAP_MS) } : {});
const mail = mailer();
const codeTries = new Throttle(10, 10 * 60 * 1000);      // codes asked for, from one address
const accountTries = new Throttle(60, 10 * 60 * 1000);   // everything else, from one address
// new accounts made from one address in a day (NEW_ACCOUNTS, 3 unless set): throwaway captains to grief others are slow to make
const newAccounts = new Throttle(Number(process.env.NEW_ACCOUNTS) || 3, 24 * 3600 * 1000);
const saveAccounts = () => db.putDoc('accounts', accounts.save());
const parties = new Parties();
const TOKEN = /^[0-9a-f]{32}$/;
/** What the menu shows of an account's captain, and whether there is one yet (a new account has none till it sails). */
const captainOf = (token) => {
  const p = profiles[token] || {};
  return { name: p.name || null, origin: p.origin || null, voice: p.voice || null, fresh: !p.name };
};
/** Every live connection playing as this captain, at home or out on a voyage. */
const liveFor = (token) => [...instances.values(), ...[...voyages.values()].map((v) => v.host)].flatMap((h) => [...h.sessions].filter((se) => se.token === token));
/** Put every window playing this captain ashore, saving them as they go. */
function kickAll(token, why = 'kicked') {
  for (const se of liveFor(token)) { se.send(JSON.stringify({ t: why })); se.close(); }
}

/**
 * The party's routes (server/parties.js), all JSON, for a signed-in browser (its session as "Authorization: Bearer").
 *   GET  /party                 { party } : null, or { code, max, leader, members: [{ id, name, me, leader, at, sea, left, follow }] }
 *   POST /party/new             a new party, led by this captain (leaving any other)
 *   POST /party/join   { code } into a friend's party (leaving any other)
 *   POST /party/leave
 *   POST /party/remove { id }   the leader takes a member out
 * Each answers with the party as GET does. A guest is refused ({ error: 'account' }): parties sail shared voyages,
 * which need an account.
 */
function partyView(account) {
  const party = parties.of(account.id);
  if (!party) return null;
  return {
    code: party.code, max: PARTY_MAX, leader: party.leader === account.id,
    members: party.members.map((id) => {
      const a = accounts.accounts[id], p = a && profiles[a.profile];
      return { id, name: p?.name || 'A new captain', me: id === account.id, leader: id === party.leader, ...(a ? whereIs(a.profile) : { at: 'offline' }) };
    }),
  };
}
function partyRoute(req, res, route) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (!accountTries.allow(fromOf(req))) { req.resume(); return reply(429, { ok: false, error: 'busy' }); }
  const secret = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const account = accounts.bySession(secret);
  if (!account) { req.resume(); return reply(secret ? 401 : 403, { ok: false, error: secret ? 'signedOut' : 'account' }); }
  if (req.method === 'GET' && route === '') return reply(200, { ok: true, party: partyView(account) });
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'GET, POST' }); res.end('GET or POST'); return; }
  let text = '', over = false;
  req.setEncoding('utf8');
  req.on('data', (d) => { if (text.length + d.length > 1024) over = true; else text += d; });
  req.on('end', () => {
    if (over) return reply(413, { ok: false, error: 'invalid' });
    const body = parseBody(text, 'application/json');
    let r;
    if (route === '/new') r = parties.create(account.id);
    else if (route === '/join') r = parties.join(body.code, account.id);
    else if (route === '/leave') { parties.leave(account.id); r = { ok: true }; }
    else if (route === '/remove') r = parties.remove(account.id, String(body.id ?? ''));
    else return reply(404, { ok: false, error: 'invalid' });
    if (!r.ok) return reply(r.error === 'noParty' ? 404 : 409, { ...r, party: partyView(account) });
    return reply(200, { ok: true, party: partyView(account) });
  });
}

/**
 * The account's routes, all JSON. A signed-in browser sends its session as "Authorization: Bearer <secret>".
 *   POST /account/code        { email }                 a code to sign up or in, emailed
 *   POST /account/verify      { email, code, guest }    signs in: { session, email, created, linked, captain }
 *   GET  /account                                       { email, created, captain, devices } ({ signedIn: false } for a guest)
 *   POST /account/logout                                this browser
 *   POST /account/logout-all                            every browser, and every window at sea is put ashore
 *   POST /account/delete-code                           a code to delete the account, emailed
 *   POST /account/delete      { code }                  the account and its captain, gone for good
 */
function accountRoute(req, res, route) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  const from = fromOf(req);
  if (!accountTries.allow(from)) { req.resume(); return reply(429, { ok: false, error: 'busy' }); }
  const secret = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const me = () => accounts.bySession(secret);
  if (req.method === 'GET' && route === '') {
    if (!secret) return reply(200, { ok: false, signedIn: false });      // a guest's menu asking: nothing to refuse
    const a = me();
    if (!a) return reply(401, { ok: false, error: 'signedOut' });
    const devices = Object.values(accounts.sessions).filter((x) => x.id === a.id).length;
    return reply(200, { ok: true, email: a.email, created: a.created, captain: captainOf(a.profile), devices });
  }
  if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST' }); res.end('POST only'); return; }
  let text = '', over = false;
  req.setEncoding('utf8');
  req.on('data', (d) => { if (text.length + d.length > 2048) over = true; else text += d; });
  req.on('end', async () => {
    if (over) return reply(413, { ok: false, error: 'invalid' });
    const body = parseBody(text, 'application/json');
    const sendCode = async (email, purpose) => {
      const got = accounts.requestCode(email, purpose);
      if (!got.ok) return reply(got.error === 'invalid' || got.error === 'throwaway' ? 400 : 429, got);
      const sent = await mail.send({ to: got.email, ...codeMail(got.code, purpose, got.known) });
      return sent ? reply(200, { ok: true }) : reply(502, { ok: false, error: 'mail' });
    };
    if (route === '/code') {
      if (!codeTries.allow(from)) return reply(429, { ok: false, error: 'busy' });
      // no code for a new account once this address has made its day's worth (an account already made signs in as ever)
      if (!accounts.find(body.email) && newAccounts.full(from)) return reply(429, { ok: false, error: 'tooMany' });
      return sendCode(body.email, 'signin');
    }
    if (route === '/verify') {
      const guest = typeof body.guest === 'string' && TOKEN.test(body.guest) ? body.guest : null;
      const r = accounts.signIn(body.email, body.code, {
        guest,
        // a guest's captain who is not out on a voyage, held for them, can be taken in; one held is taken too, as it is theirs
        guestOk: (t) => !!profiles[t],
        newToken: () => store.token(),
      });
      if (!r.ok) return reply(r.error === 'invalid' ? 400 : 401, r);
      if (r.created) newAccounts.allow(from);
      db.tx(() => {
        if (!profiles[r.account.profile]) { profiles[r.account.profile] = {}; persist(r.account.profile); }
        saveAccounts();
      });
      console.log(`Account ${r.created ? 'created' : 'signed in'}: ${r.account.id}${r.linked ? ' (took in a guest captain)' : ''}`);
      return reply(200, { ok: true, session: r.session, email: r.account.email, created: r.created, linked: r.linked, captain: captainOf(r.account.profile) });
    }
    const a = me();
    if (!a) return reply(401, { ok: false, error: 'signedOut' });
    if (route === '/logout') { accounts.signOut(secret); saveAccounts(); return reply(200, { ok: true }); }
    if (route === '/logout-all') { const n = accounts.signOutAll(a.id); saveAccounts(); kickAll(a.profile, 'signedOut'); return reply(200, { ok: true, devices: n }); }
    if (route === '/delete-code') {
      if (!codeTries.allow(from)) return reply(429, { ok: false, error: 'busy' });
      return sendCode(a.email, 'delete');
    }
    if (route === '/delete') {
      const r = accounts.remove(a.id, body.code);
      if (!r.ok) return reply(r.error === 'invalid' ? 400 : 401, r);
      // ashore first (which saves them), then a ship still held for them on a voyage goes down, then the captain is gone
      kickAll(r.profile, 'signedOut');
      parties.leave(a.id);
      heldFor(r.profile)?.host.abandon(r.profile);
      instances.delete(r.profile);
      delete profiles[r.profile];
      db.tx(() => { persist(r.profile); saveAccounts(); });
      console.log(`Account deleted: ${a.id}`);
      return reply(200, { ok: true });
    }
    reply(404, { ok: false, error: 'invalid' });
  });
}

// ---------------------------------------------------------------------------
// The Tally: each side's top captains and the Crown's wanted list (server/tally.js), worked out once a minute.
// server/data/tally-hidden.json, if the owner writes one, is a list of captains' names or uids to keep off it.
// ---------------------------------------------------------------------------
let tally = buildTally({}, {});
function refreshTally() {
  const hidden = new Set(readJson('tally-hidden.json', []).map((x) => String(x).toLowerCase()));
  const opts = { owns: (token) => accounts.owns(token), hidden };
  const crowned = crownSeasons(profiles, { ...opts, last: tallyState.last });
  if (crowned.last !== tallyState.last) {
    for (const h of crowned.honors) (tallyState.pending[h.uid] ||= []).push(h);
    tallyState.last = crowned.last;
    // a captain not in play is given it now; one in play, the next time her profile is loaded
    db.tx(() => {
      for (const [token, prof] of Object.entries(profiles)) if (!liveFor(token).length && !heldFor(token) && giveHonors(prof, tallyState.pending)) persist(token);
      db.putDoc('tally', tallyState);
    });
    for (const h of crowned.honors) console.log(`Season ${h.season}: ${h.title} goes to ${h.uid}`);
  }
  tally = buildTally(profiles, opts);
}
refreshTally();
setInterval(refreshTally, 60 * 1000).unref();
setTallySource((uid) => boardFor(tally, uid));

// ---------------------------------------------------------------------------
// Static files: only the game's own folders.
// ---------------------------------------------------------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.json': 'application/json', '.css': 'text/css', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const SERVED = ['index.html', 'src/', 'assets/', 'home/'];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  if (url.pathname === '/home') { res.writeHead(302, { location: '/home/' }); res.end(); return; }      // so the page's relative addresses hold
  if (rel === 'home/') rel = 'home/index.html';
  if (url.pathname === '/signup') { signUp(req, res); return; }
  if (url.pathname === '/account' || url.pathname.startsWith('/account/')) { accountRoute(req, res, url.pathname.slice('/account'.length)); return; }
  if (url.pathname === '/party' || url.pathname.startsWith('/party/')) { partyRoute(req, res, url.pathname.slice('/party'.length)); return; }
  if (url.pathname === '/regions') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(world.regionCounts())); return; }
  if (url.pathname === '/opening') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(world.openingInfo())); return; }
  if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ ok: true, players: [...instances.values(), ...[...voyages.values()].map(v => v.host)].reduce((n, h) => n + h.sessions.size, 0), instances: instances.size, voyages: voyages.size })); return; }
  if (url.pathname === '/tally.json') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(publicTally(tally))); return; }
  if (url.pathname === '/tally' || url.pathname === '/tally/') { res.writeHead(302, { location: '/home/tally.html' }); res.end(); return; }
  if (url.pathname === '/voyages') {
    // a signed-in browser sends its session, as to /account, to hear about the sittings it would join
    const account = accounts.bySession(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(voyageList(account)));
    return;
  }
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
  let session = null, instanceToken = null, waiting = null, account = null;
  const send = (data) => {
    if (ws.readyState !== ws.OPEN) return;
    // a browser too slow to keep up is dropped rather than buffered without end
    if (ws.bufferedAmount > 2 * 1024 * 1024) { ws.terminate(); return; }
    ws.send(data);
  };
  /** Into the world asked for: the cove, a fresh voyage, or the voyage their ship is still out on. */
  const start = (msg) => {
    const held = heldFor(instanceToken);
    if (held && held.map !== map) {
      // their ship is still out on a voyage, held by her crew (src/sim/host.js): back to her, or give her up, first
      waiting = msg;
      send(JSON.stringify({ t: 'atSea', map: held.map, name: held.world.map.name, left: Math.max(0, Math.round(held.world.endsAt - held.world.t)),
        cls: held.host.awayFor(instanceToken).player.ship.cls }));
      return;
    }
    waiting = null;
    // out to sea with their party, if they have one (World.allied); a ship held for them keeps the party she had
    const out = !held && map && MAP_BY_ID[map] ? voyageFor(map, instanceToken, account) : null;
    session = (held ? held.host : out ? out.v.host : instanceFor(instanceToken)).open(send);
    session.receive(JSON.stringify({ ...msg, token: instanceToken, party: out?.party ?? null }));
    persist(instanceToken);
  };
  ws.on('message', (data) => {
    if (session) return session.receive(data.toString());
    let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
    if (waiting && msg?.t === 'abandon') {
      // they give up the ship that was held for them: she goes down, and on into the cove
      heldFor(instanceToken)?.host.abandon(instanceToken);
      persist(instanceToken);
      start(waiting);
      return;
    }
    if (msg?.t !== 'hello' || waiting) return;
    // signed in: the account's captain. A session that has run out or been signed out is told so, and goes no further.
    // Otherwise a guest: the token their browser keeps, unless an account owns that captain now (or it is new)
    if (msg.session != null) {
      account = accounts.bySession(msg.session);
      if (!account) { send(JSON.stringify({ t: 'signedOut' })); ws.close(); return; }
      instanceToken = account.profile;
    } else instanceToken = typeof msg.token === 'string' && TOKEN.test(msg.token) && profiles[msg.token] && !accounts.owns(msg.token) ? msg.token : store.token();
    if (!profiles[instanceToken]) { profiles[instanceToken] = {}; persist(instanceToken); }
    // A profile can have only one live captain, including across map transitions.
    for (const host of [...instances.values(), ...[...voyages.values()].map(v => v.host)]) {
      for (const other of [...host.sessions]) if (other.token === instanceToken) {
        other.send(JSON.stringify({ t: 'kicked' }));
        other.close();
      }
    }
    start(msg);
  });
  const close = () => {
    session?.close();
    persist(instanceToken);
    const host = instances.get(instanceToken);
    if (host && !host.sessions.size) instances.delete(instanceToken);
  };
  ws.on('close', close);
  ws.on('error', close);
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
  for (const host of instances.values()) host.advance(real);
  for (const v of voyages.values()) {
    v.host.advance(real);
    // let a sitting go once it's over and everyone has left, or when it's been empty a while; a ship held
    // for a captain who is away keeps it going (they may come back to her) till it is over
    const someone = v.host.sessions.size || v.host.away.size;
    v.empty = someone ? 0 : v.empty + real;
    if (v.empty > 30 || (v.world.finished() && !someone)) { voyages.delete(v.id); console.log(`Voyage ${v.id} to ${v.world.map.name} is over`); }
  }
  slowest = Math.max(slowest, performance.now() - a);
}, 1000 / 60);

setInterval(() => {
  save();
  console.log(`${new Date().toISOString()} players ${world.players.size}, ships ${world.ships.size}, voyages ${voyages.size}, slowest step ${slowest.toFixed(1)} ms`);
  slowest = 0;
}, 30000);

// a copy of the database each day, kept in DATA_DIR/backups (checked hourly, and as the server starts)
const backup = () => {
  try { const f = dailyBackup(db, DATA, Number(process.env.BACKUP_KEEP) || 14); if (f) console.log(`Backed up to ${f}`); }
  catch (e) { console.error('The daily backup failed:', e.message); }
};
backup();
setInterval(backup, 3600 * 1000).unref();

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { save(); db.close(); console.log('Saved. Fair winds.'); process.exit(0); });
}

server.listen(PORT, () => console.log(`Serving the Caribbean on http://localhost:${PORT}${PRODUCTION ? ' (production: debug orders refused)' : ''}`));
