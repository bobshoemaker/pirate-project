/**
 * The sittings of the voyages: each one a world of one map that captains are sent to (server/server.js).
 *
 * A departure joins the map's open sitting for the captain's pool while it has room and is young enough
 * (Voyage.joinable in src/sim/voyage.js), or a new one opens. Pools keep apart who should not meet: signed-in
 * captains in the beginner boat ('beginner') sail with each other, everyone else signed in ('open') together, and a
 * guest (pool null) always gets a sitting of their own, since shared voyages need an account. Nobody is sent back
 * into a sitting they have already sailed in, where they would know what had been taken and what was left.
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

  /** Where a departure goes: { sitting, fresh } (fresh: a new one was opened for it). */
  join(map, pool, token) {
    const open = this.open(map, pool, token);
    if (open) { open.sailed.add(token); return { sitting: open, fresh: false }; }
    const v = { id: this.next++, map, pool, sailed: new Set([token]), empty: 0, ...this.make(map) };
    this.all.set(v.id, v);
    return { sitting: v, fresh: true };
  }

  /** How many captains are still out (not yet done) in a sitting. */
  static out(v) { return [...v.world.players.values()].filter((p) => !p.voyage?.done).length; }

  values() { return this.all.values(); }
  delete(id) { return this.all.delete(id); }
  get size() { return this.all.size; }
}
