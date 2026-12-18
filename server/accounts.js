/**
 * Captains' accounts: an email address, signed in with a six-digit code sent to it. No passwords.
 *
 * A captain is still a profile kept under a random token (server/server.js, in the database: server/db.js); an account owns one,
 * so the same captain can be sailed from any browser. Someone who plays without an account is a guest, as before:
 * their browser keeps the token. Signing up from a guest's browser makes that guest's captain the account's, and
 * from then on the bare token no longer opens it (owns): only a signed-in session does.
 *
 * A browser signed in holds a session secret (64 hex characters); only its SHA-256 is kept here, so the saved file
 * cannot be used to sign in. Codes are kept the same way, in memory only, and run out after CODE_LIFE or MAX_TRIES
 * wrong guesses. How often a code can be asked for, for one address, is limited (CODE_GAP, CODE_HOUR); the server
 * also limits how often one connection may ask (server.js).
 *
 * Saved as { accounts: { id: { id, email, profile, created } }, sessions: { hash: { id, created, seen } } }
 * in the database (server/db.js), as the document "accounts".
 */
import crypto from 'node:crypto';
import { cleanEmail } from './signups.js';
import { throwaway } from './throwaway.js';

export const CODE_LIFE = 10 * 60 * 1000;          // a code is good for ten minutes
export const MAX_TRIES = 5;                       // wrong guesses before a code is thrown away
export const CODE_GAP = 30 * 1000;                // at least this long between codes for one address
export const CODE_HOUR = 5;                       // and no more than this many in an hour
export const SESSION_LIFE = 180 * 24 * 3600 * 1000;   // a session not used for six months is let go
export const MAX_SESSIONS = 20;                   // browsers signed in to one account at once; the oldest goes first
const PURPOSES = new Set(['signin', 'delete']);

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const codeHash = (email, purpose, code) => sha(`${purpose}:${email}:${code}`);
const SECRET = /^[0-9a-f]{64}$/;

export class Accounts {
  /** saved: what save() gave; now(): the clock in ms, and codeGap the spacing of codes (both for tests). */
  constructor(saved = {}, { now = () => Date.now(), codeGap = CODE_GAP } = {}) {
    this.now = now;
    this.codeGap = codeGap;
    this.accounts = { ...(saved?.accounts || {}) };
    this.sessions = { ...(saved?.sessions || {}) };
    this.byEmail = new Map(Object.values(this.accounts).map((a) => [a.email, a]));
    this.byProfile = new Map(Object.values(this.accounts).map((a) => [a.profile, a]));
    this.codes = new Map();        // email -> { hash, purpose, expires, tries }
    this.asked = new Map();        // email -> times a code was sent, in the last hour
  }

  save() { return { accounts: this.accounts, sessions: this.sessions }; }

  /** Whether an account owns the captain under this profile token. */
  owns(token) { return this.byProfile.has(token); }

  /** The account with this address, or null. */
  find(email) { return this.byEmail.get(cleanEmail(email)) || null; }

  /**
   * A fresh code for an address. purpose: 'signin' (signing up or in) or 'delete' (deleting the account, which must
   * exist). Returns { ok: true, code, email, known } for the server to send, or { ok: false, error }:
   * 'invalid' (not an address), 'wait' (one was sent moments ago), 'busy' (too many this hour), 'unknown' (no account
   * to delete), 'throwaway' (a new account at a throwaway email service: server/throwaway.js).
   */
  requestCode(raw, purpose = 'signin') {
    const email = cleanEmail(raw), now = this.now();
    if (!email || !PURPOSES.has(purpose)) return { ok: false, error: 'invalid' };
    if (purpose === 'delete' && !this.byEmail.has(email)) return { ok: false, error: 'unknown' };
    if (purpose === 'signin' && !this.byEmail.has(email) && throwaway(email)) return { ok: false, error: 'throwaway' };
    const times = (this.asked.get(email) || []).filter((t) => now - t < 3600 * 1000);
    if (times.length && now - times[times.length - 1] < this.codeGap) return { ok: false, error: 'wait', wait: Math.ceil((this.codeGap - (now - times[times.length - 1])) / 1000) };
    if (times.length >= CODE_HOUR) return { ok: false, error: 'busy' };
    times.push(now);
    this.asked.set(email, times);
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    this.codes.set(email, { hash: codeHash(email, purpose, code), purpose, expires: now + CODE_LIFE, tries: 0 });
    if (this.asked.size > 10000) for (const [k, v] of this.asked) if (!v.some((t) => now - t < 3600 * 1000)) this.asked.delete(k);
    return { ok: true, code, email, known: this.byEmail.has(email) };
  }

  /** Whether this is the code last sent to that address for that purpose: a right one is used up, a wrong one counts. */
  checkCode(raw, code, purpose) {
    const email = cleanEmail(raw), c = email && this.codes.get(email), now = this.now();
    if (!c || c.purpose !== purpose) return 'invalid';
    if (now > c.expires) { this.codes.delete(email); return 'expired'; }
    const given = String(code ?? '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(given) || !crypto.timingSafeEqual(Buffer.from(c.hash), Buffer.from(codeHash(email, purpose, given)))) {
      if (++c.tries >= MAX_TRIES) { this.codes.delete(email); return 'expired'; }
      return 'wrong';
    }
    this.codes.delete(email);
    return 'ok';
  }

  /**
   * Sign up or in with the code sent to an address. guest: the token this browser plays as, if any; guestOk(token):
   * whether it names a captain that can be taken into a new account; newToken(): a fresh profile token.
   * A new account takes the guest's captain (linked), or a new one. Returns { ok: true, session, account, created,
   * linked } or { ok: false, error } ('invalid', 'wrong', 'expired').
   */
  signIn(raw, code, { guest = null, guestOk = () => false, newToken }) {
    const checked = this.checkCode(raw, code, 'signin');
    if (checked !== 'ok') return { ok: false, error: checked };
    const email = cleanEmail(raw), now = this.now();
    let account = this.byEmail.get(email), created = false, linked = false;
    if (!account) {
      linked = !!guest && !this.owns(guest) && guestOk(guest);
      account = { id: crypto.randomBytes(12).toString('hex'), email, profile: linked ? guest : newToken(), created: new Date(now).toISOString() };
      this.accounts[account.id] = account;
      this.byEmail.set(email, account);
      this.byProfile.set(account.profile, account);
      created = true;
    }
    return { ok: true, session: this.open(account.id), account, created, linked };
  }

  /** A new session for an account: its secret, which only the browser keeps. */
  open(id) {
    const secret = crypto.randomBytes(32).toString('hex'), now = this.now();
    this.sessions[sha(secret)] = { id, created: now, seen: now };
    const mine = Object.entries(this.sessions).filter(([, s]) => s.id === id).sort((a, b) => a[1].seen - b[1].seen);
    for (const [h] of mine.slice(0, Math.max(0, mine.length - MAX_SESSIONS))) delete this.sessions[h];
    return secret;
  }

  /** The account a session secret is signed in to, or null (and a session run out is let go). */
  bySession(secret) {
    if (typeof secret !== 'string' || !SECRET.test(secret)) return null;
    const h = sha(secret), s = this.sessions[h], now = this.now();
    if (!s) return null;
    const account = this.accounts[s.id];
    if (!account || now - s.seen > SESSION_LIFE) { delete this.sessions[h]; return null; }
    s.seen = now;
    return account;
  }

  /** Sign this browser out. */
  signOut(secret) { if (typeof secret === 'string' && SECRET.test(secret)) delete this.sessions[sha(secret)]; }

  /** Sign every browser out of an account. Returns how many sessions there were. */
  signOutAll(id) {
    let n = 0;
    for (const [h, s] of Object.entries(this.sessions)) if (s.id === id) { delete this.sessions[h]; n++; }
    return n;
  }

  /** Delete an account, with a code sent for that. Returns { ok: true, profile } (the captain to delete) or { ok: false, error }. */
  remove(id, code) {
    const account = this.accounts[id];
    if (!account) return { ok: false, error: 'invalid' };
    const checked = this.checkCode(account.email, code, 'delete');
    if (checked !== 'ok') return { ok: false, error: checked };
    this.signOutAll(id);
    delete this.accounts[id];
    this.byEmail.delete(account.email);
    this.byProfile.delete(account.profile);
    return { ok: true, profile: account.profile };
  }
}
