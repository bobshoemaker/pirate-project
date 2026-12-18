/**
 * The sittings of the voyages: each one a world of one map that captains are sent to (server/server.js).
 *
 * A departure joins the map's open sitting for the captain's pool while it has room and is young enough
 * (Voyage.joinable in src/sim/voyage.js), or a new one opens. Pools keep apart who should not meet: signed-in
 * captains in the beginner boat ('beginner') sail with each other, everyone else signed in ('open') together, and a
 * guest (pool null) always gets a sitting of their own, since shared voyages need an account. Nobody is sent back
 * into a sitting they have already sailed in, where they would know what had been taken and what was left.
 *
 * A party (server/parties.js) sails together: a captain whose party mate is still out on the sea they chose follows
 * them into that sitting, whatever its pool, while it is young enough, with room kept for the rest of the party
 * beyond the sitting's usual number (extra).
 */
export class Sittings {
  /** make(map): a new sitting's { world, host }, its world a Voyage. */
  constructor(make) {
    this.make = make;
    this.all = new Map();      // id -> { id, map, pool, sailed, world, host, empty }
    this.next = 1;
  }

  /** The open sitting of a map that a captain of this pool would join, or null (always null for a guest). */
  open(map, pool, token) {
    if (!pool) return null;
    for (const v of this.all.values()) if (v.map === map && v.pool === pool && !v.sailed.has(token) && v.world.joinable()) return v;
    return null;
  }

  /** The sitting of a map where one of these captains (their tokens) is still out, if this captain may follow them in. */
  follow(map, mates, token, extra = 0) {
    for (const v of this.all.values()) {
      if (v.map !== map || v.sailed.has(token) || !v.world.joinable(extra)) continue;
      if (mates.some((t) => Sittings.holds(v, t))) return v;
    }
    return null;
  }

  /** Whether a captain (token) is still out in a sitting: aboard, or away with their ship held for them. */
  static holds(v, token) {
    for (const se of v.host.sessions) if (se.token === token && se.player && !se.player.voyage?.done) return true;
    return !!v.host.awayFor(token);
  }

  /**
   * Where a departure goes: { sitting, fresh, followed } (fresh: a new one was opened for it; followed: it went after
   * a party mate). mates: the tokens of the captain's party mates, extra: the room kept for them.
   */
  join(map, pool, token, { mates = [], extra = 0 } = {}) {
    const after = mates.length ? this.follow(map, mates, token, extra) : null;
    if (after) { after.sailed.add(token); return { sitting: after, fresh: false, followed: true }; }
    const open = this.open(map, pool, token);
    if (open) { open.sailed.add(token); return { sitting: open, fresh: false, followed: false }; }
    const v = { id: this.next++, map, pool, sailed: new Set([token]), empty: 0, ...this.make(map) };
    this.all.set(v.id, v);
    return { sitting: v, fresh: true, followed: false };
  }

  /** How many captains are still out (not yet done) in a sitting. */
  static out(v) { return [...v.world.players.values()].filter((p) => !p.voyage?.done).length; }

  values() { return this.all.values(); }
  delete(id) { return this.all.delete(id); }
  get size() { return this.all.size; }
}
