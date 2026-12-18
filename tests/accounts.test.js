import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { Accounts, CODE_LIFE, CODE_GAP, CODE_HOUR, MAX_TRIES, SESSION_LIFE } from '../server/accounts.js';
import { mailer, codeMail } from '../server/mail.js';
import { Db } from '../server/db.js';

/** A document the running server has saved in its database. */
const savedDoc = (data, name) => { const db = new Db(join(data, 'pirate.db')); try { return db.doc(name); } finally { db.close(); } };

const clock = () => { let t = 1e12; const now = () => t; now.add = (ms) => { t += ms; }; return now; };
let n = 0;
const newToken = () => (++n).toString(16).padStart(32, '0');

test('accounts: a code signs up a new address, taking in the guest captain; the same address signs in again later', () => {
  const now = clock(), a = new Accounts({}, { now });
  const got = a.requestCode('  Anne@Example.com ');
  assert.equal(got.ok, true); assert.equal(got.email, 'anne@example.com'); assert.match(got.code, /^\d{6}$/); assert.equal(got.known, false);
  const guest = 'a'.repeat(32);
  const r = a.signIn('anne@example.com', got.code, { guest, guestOk: (t) => t === guest, newToken });
  assert.equal(r.ok, true); assert.equal(r.created, true); assert.equal(r.linked, true); assert.equal(r.account.profile, guest);
  assert.match(r.session, /^[0-9a-f]{64}$/);
  assert.equal(a.bySession(r.session).email, 'anne@example.com');
  assert.equal(a.owns(guest), true, 'the bare token no longer opens her');
  // a second browser: the same account and captain, and its own guest is left alone
  now.add(CODE_GAP);
  const again = a.requestCode('anne@example.com');
  assert.equal(again.known, true);
  const r2 = a.signIn('anne@example.com', again.code, { guest: 'b'.repeat(32), guestOk: () => true, newToken });
  assert.equal(r2.created, false); assert.equal(r2.linked, false); assert.equal(r2.account.profile, guest); assert.notEqual(r2.session, r.session);
  assert.equal(a.owns('b'.repeat(32)), false);
});

test('accounts: without a guest to take in, a new account gets a new captain', () => {
  const a = new Accounts();
  const got = a.requestCode('ben@example.com');
  const r = a.signIn('ben@example.com', got.code, { guest: 'c'.repeat(32), guestOk: () => false, newToken });
  assert.equal(r.linked, false); assert.match(r.account.profile, /^[0-9a-f]{32}$/); assert.notEqual(r.account.profile, 'c'.repeat(32));
});

test('accounts: a code is good once, for ten minutes, and only for so many wrong guesses', () => {
  const now = clock(), a = new Accounts({}, { now });
  const opts = { newToken };
  let got = a.requestCode('cat@example.com');
  assert.equal(a.signIn('dog@example.com', got.code, opts).error, 'invalid', 'another address has no code');
  const wrong = got.code === '000000' ? '111111' : '000000';
  for (let i = 1; i < MAX_TRIES; i++) assert.equal(a.signIn('cat@example.com', wrong, opts).error, 'wrong');
  assert.equal(a.signIn('cat@example.com', wrong, opts).error, 'expired', 'too many guesses throw it away');
  assert.equal(a.signIn('cat@example.com', got.code, opts).error, 'invalid', 'even the right one, after that');
  now.add(CODE_GAP);
  got = a.requestCode('cat@example.com');
  now.add(CODE_LIFE + 1);
  assert.equal(a.signIn('cat@example.com', got.code, opts).error, 'expired');
  now.add(CODE_GAP);
  got = a.requestCode('cat@example.com');
  assert.equal(a.signIn('cat@example.com', ` ${got.code.slice(0, 3)} ${got.code.slice(3)} `, opts).ok, true, 'spaces are forgiven');
  assert.equal(a.signIn('cat@example.com', got.code, opts).error, 'invalid', 'used up');
  // a delete code is not a sign-in code
  now.add(CODE_GAP);
  const del = a.requestCode('cat@example.com', 'delete');
  assert.equal(a.signIn('cat@example.com', del.code, opts).error, 'invalid');
});

test('accounts: codes for one address are spaced out and limited each hour; nonsense addresses are refused', () => {
  const now = clock(), a = new Accounts({}, { now });
  assert.equal(a.requestCode('not an address').error, 'invalid');
  assert.equal(a.requestCode('nobody@example.com', 'delete').error, 'unknown', 'no account to delete');
  assert.equal(a.requestCode('dan@example.com').ok, true);
  const soon = a.requestCode('dan@example.com');
  assert.equal(soon.error, 'wait'); assert.ok(soon.wait > 0 && soon.wait <= CODE_GAP / 1000);
  for (let i = 1; i < CODE_HOUR; i++) { now.add(CODE_GAP); assert.equal(a.requestCode('dan@example.com').ok, true); }
  now.add(CODE_GAP);
  assert.equal(a.requestCode('dan@example.com').error, 'busy');
  now.add(3600 * 1000);
  assert.equal(a.requestCode('dan@example.com').ok, true, 'an hour later, again');
});

test('accounts: sessions sign out one at a time or all together, run out unused, and are saved only as hashes', () => {
  const now = clock(), a = new Accounts({}, { now });
  const sign = (email) => { now.add(CODE_GAP); const c = a.requestCode(email); return a.signIn(email, c.code, { newToken }); };
  const one = sign('eve@example.com'), two = sign('eve@example.com'), other = sign('fay@example.com');
  a.signOut(one.session);
  assert.equal(a.bySession(one.session), null); assert.ok(a.bySession(two.session));
  const three = sign('eve@example.com');
  assert.equal(a.signOutAll(one.account.id), 2);
  assert.equal(a.bySession(two.session), null); assert.equal(a.bySession(three.session), null);
  assert.ok(a.bySession(other.session), 'another account is untouched');
  const saved = JSON.stringify(a.save());
  assert.equal(saved.includes(other.session), false, 'the secret itself is never kept');
  const b = new Accounts(JSON.parse(saved), { now });
  assert.equal(b.bySession(other.session).email, 'fay@example.com', 'still signed in after a restart');
  assert.equal(b.owns(other.account.profile), true);
  now.add(SESSION_LIFE + 1);
  assert.equal(b.bySession(other.session), null, 'six months unused');
  assert.equal(b.bySession('nonsense'), null); assert.equal(b.bySession(undefined), null);
});

test('accounts: deleting takes a delete code, signs everyone out and frees the address', () => {
  const now = clock(), a = new Accounts({}, { now });
  let c = a.requestCode('gus@example.com');
  const r = a.signIn('gus@example.com', c.code, { newToken });
  assert.equal(a.remove(r.account.id, '123456').error, 'invalid', 'no delete code asked for');
  now.add(CODE_GAP);
  c = a.requestCode('gus@example.com', 'delete');
  const wrong = c.code === '000000' ? '111111' : '000000';
  assert.equal(a.remove(r.account.id, wrong).error, 'wrong');
  const gone = a.remove(r.account.id, c.code);
  assert.equal(gone.ok, true); assert.equal(gone.profile, r.account.profile);
  assert.equal(a.bySession(r.session), null); assert.equal(a.owns(r.account.profile), false); assert.equal(a.find('gus@example.com'), null);
  now.add(CODE_GAP);
  c = a.requestCode('gus@example.com');
  assert.equal(c.known, false, 'the address can make a new account');
});

test('mail: without a key the code is printed, not sent; with one it goes to Resend', async () => {
  const said = [];
  const quiet = mailer({ apiKey: '', log: (m) => said.push(m) });
  assert.equal(quiet.live, false);
  const m = codeMail('042917', 'signin', false);
  assert.match(m.subject, /^042917 /); assert.match(m.text, /create your Pirate Project account is 042917/);
  assert.match(codeMail('1', 'delete').text, /deletes your account/);
  assert.equal(await quiet.send({ to: 'a@example.com', ...m }), true);
  assert.match(said[0], /a@example\.com: 042917/);
  const calls = [];
  const live = mailer({ apiKey: 're_test', from: 'Pirate Project <c@example.com>', log: () => {}, fetch: async (url, opts) => { calls.push([url, opts]); return { ok: true }; } });
  assert.equal(await live.send({ to: 'b@example.com', ...m }), true);
  assert.equal(calls[0][0], 'https://api.resend.com/emails');
  assert.equal(calls[0][1].headers.authorization, 'Bearer re_test');
  assert.deepEqual(JSON.parse(calls[0][1].body).to, ['b@example.com']);
  assert.throws(() => mailer({ apiKey: 're_test', from: '' }), /MAIL_FROM/);
});

test('server: a guest signs up by code and keeps their captain, signs in on another browser, is signed out everywhere, and deletes', async (t) => {
  const data = await mkdtemp(join(tmpdir(), 'pirate-accounts-test-'));
  const listener = net.createServer(); await new Promise((r) => listener.listen(0, '127.0.0.1', r)); const port = listener.address().port; await new Promise((r) => listener.close(r));
  const env = { ...process.env, PORT: String(port), DATA_DIR: data, NO_DEBUG: '1', CODE_GAP_MS: '1' };
  delete env.RESEND_API_KEY;
  const child = spawn(process.execPath, ['server/server.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const sockets = []; let log = '', out = '';
  child.stderr.on('data', (d) => { log += d; }); child.stdout.on('data', (d) => { out += d; });
  const stop = async () => { if (child.exitCode !== null || child.signalCode !== null) return; const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGTERM'); await gone; };
  t.after(async () => { for (const ws of sockets) ws.close(); await stop(); await rm(data, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('Startup timeout ' + log)), 15000); child.stdout.on('data', (d) => { if (String(d).includes('Serving')) { clearTimeout(timer); resolve(); } }); });
  const base = `http://127.0.0.1:${port}`;
  const call = async (route, body, session) => {
    const res = await fetch(base + '/account' + route, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(session ? { authorization: 'Bearer ' + session } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  // the code is printed in the console when there is no mail key
  const codeFor = async (email) => {
    for (let i = 0; i < 100; i++) { const m = [...out.matchAll(new RegExp(`To ${email.replace('.', '\\.')}: (\\d{6})`, 'g'))].pop(); if (m) { out = out.replace(m[0], ''); return m[1]; } await new Promise((r) => setTimeout(r, 20)); }
    throw Error('no code printed ' + out);
  };
  async function connect(hello) {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); sockets.push(ws); const messages = [];
    ws.on('message', (d, binary) => { if (!binary) messages.push(JSON.parse(d)); });
    await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
    ws.send(JSON.stringify({ t: 'hello', name: 'Anne', ...hello }));
    const wait = async (pred) => { for (let i = 0; i < 250; i++) { const m = messages.find(pred); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } throw Error('Missing message ' + log); };
    return { ws, wait, messages };
  }

  // a guest plays, then signs up from the same browser
  const guest = await connect({});
  const token = (await guest.wait((m) => m.t === 'welcome')).token;
  await guest.wait((m) => m.t === 's');
  assert.equal((await call('/code', { email: 'not an address' })).error, 'invalid');
  assert.equal((await call('/code', { email: 'anne@example.com' })).ok, true);
  const wrong = await call('/verify', { email: 'anne@example.com', code: '00000a', guest: token });
  assert.equal(wrong.status, 401);
  const signed = await call('/verify', { email: 'anne@example.com', code: await codeFor('anne@example.com'), guest: token });
  assert.equal(signed.ok, true); assert.equal(signed.created, true); assert.equal(signed.linked, true); assert.equal(signed.captain.name, 'Anne');
  const saved = savedDoc(data, 'accounts');
  assert.equal(Object.values(saved.accounts)[0].profile, token);
  assert.equal(JSON.stringify(saved).includes(signed.session), false);
  guest.ws.close();

  // the bare token no longer opens that captain; the session does, from any browser
  const thief = await connect({ token });
  assert.notEqual((await thief.wait((m) => m.t === 'welcome')).token, token);
  const home = await connect({ session: signed.session });
  assert.equal((await home.wait((m) => m.t === 'welcome')).token, token);
  const me = await call('', undefined, signed.session);
  assert.equal(me.email, 'anne@example.com'); assert.equal(me.captain.name, 'Anne'); assert.equal(me.devices, 1);
  assert.equal((await call('', undefined, 'f'.repeat(64))).status, 401);
  const nobody = await call('');
  assert.equal(nobody.status, 200); assert.equal(nobody.signedIn, false, 'a guest asking is not refused');

  // a second browser signs in to the same account
  assert.equal((await call('/code', { email: 'anne@example.com' })).ok, true);
  const second = await call('/verify', { email: 'anne@example.com', code: await codeFor('anne@example.com') });
  assert.equal(second.created, false); assert.equal(second.captain.name, 'Anne');
  assert.equal((await call('', undefined, second.session)).devices, 2);

  // signing out everywhere puts the window at sea ashore, and neither session works after
  assert.equal((await call('/logout-all', {}, second.session)).ok, true);
  await home.wait((m) => m.t === 'signedOut');
  assert.equal((await call('', undefined, signed.session)).status, 401);
  const stale = await connect({ session: signed.session });
  await stale.wait((m) => m.t === 'signedOut');
  assert.equal(stale.messages.some((m) => m.t === 'welcome'), false);

  // delete: a code of its own, then the account and the captain are gone
  assert.equal((await call('/code', { email: 'anne@example.com' })).ok, true);
  const third = await call('/verify', { email: 'anne@example.com', code: await codeFor('anne@example.com') });
  const live = await connect({ session: third.session }); await live.wait((m) => m.t === 'welcome');
  assert.equal((await call('/delete-code', {}, third.session)).ok, true);
  assert.equal((await call('/delete', { code: '12345' }, third.session)).status, 401);
  assert.equal((await call('/delete', { code: await codeFor('anne@example.com') }, third.session)).ok, true);
  await live.wait((m) => m.t === 'signedOut');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal((await call('', undefined, third.session)).status, 401);
  await stop();
  const db = new Db(join(data, 'pirate.db'));
  assert.equal(db.profiles()[token], undefined, 'the captain is gone');
  assert.deepEqual(db.doc('accounts').accounts, {});
  db.close();
  assert.equal(log, '');
});
