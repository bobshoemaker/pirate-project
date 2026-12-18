/**
 * Parties: up to PARTY_MAX captains with accounts who sail together (server/server.js, server/sittings.js).
 *
 * One captain starts a party and gets a short code to give to friends; a friend who types it in joins. A captain is
 * in one party at a time: joining another leaves the first. The one who started it leads, and can remove a member;
 * when the leader leaves, the longest-standing member leads, and a party left empty is gone.
 *
 * A party sails into the same voyage (sittings.js follow), its ships can't harm each other (World.allied), and each
 * sees the others on the chart. Members are known by account id, which is not a secret; profile tokens are, and are
 * never put here. Parties are kept in memory only: a server restart breaks them up, and friends start a new one.
 */
import crypto from 'node:crypto';

export const PARTY_MAX = 4;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';      // no I, L, O, 0 or 1, which are easily mistaken
export const CODE_LENGTH = 6;

/** A code as a captain might type it: upper case, without spaces or dashes. */
export const cleanCode = (raw) => String(raw ?? '').toUpperCase().replace(/[\s-]+/g, '');

export class Parties {
  constructor({ random = (n) => crypto.randomInt(0, n) } = {}) {
    this.random = random;
    this.byCode = new Map();       // code -> party { id, code, leader, members: [account id] }
    this.byMember = new Map();     // account id -> party
    this.next = 1;
  }

  /** The party a captain (account id) is in, or null. */
  of(member) { return this.byMember.get(member) || null; }

  /** A new party, led by this captain, who leaves any they were in. */
  create(member) {
    this.leave(member);
    let code;
    do code = Array.from({ length: CODE_LENGTH }, () => LETTERS[this.random(LETTERS.length)]).join(''); while (this.byCode.has(code));
    const party = { id: this.next++, code, leader: member, members: [member] };
    this.byCode.set(code, party);
    this.byMember.set(member, party);
    return { ok: true, party };
  }

  /** Join the party with this code. Errors: 'noParty' (no such code), 'full'. Already in it: nothing changes. */
  join(raw, member) {
    const party = this.byCode.get(cleanCode(raw));
    if (!party) return { ok: false, error: 'noParty' };
    if (party.members.includes(member)) return { ok: true, party };
    if (party.members.length >= PARTY_MAX) return { ok: false, error: 'full' };
    this.leave(member);
    party.members.push(member);
    this.byMember.set(member, party);
    return { ok: true, party };
  }

  /** Leave the party they are in, if any. */
  leave(member) {
    const party = this.byMember.get(member);
    if (!party) return false;
    this.byMember.delete(member);
    party.members = party.members.filter((m) => m !== member);
    if (!party.members.length) this.byCode.delete(party.code);
    else if (party.leader === member) party.leader = party.members[0];
    return true;
  }

  /** The leader takes a member out of the party. Errors: 'notLeader', 'notMember'. */
  remove(leader, member) {
    const party = this.byMember.get(leader);
    if (!party || party.leader !== leader) return { ok: false, error: 'notLeader' };
    if (member === leader || !party.members.includes(member)) return { ok: false, error: 'notMember' };
    this.leave(member);
    return { ok: true, party };
  }
}
