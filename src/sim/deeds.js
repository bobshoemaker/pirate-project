/**
 * What a captain does, as the traders' contracts count it (src/sim/traders.js CONTRACTS).
 *
 * On a voyage a deed is only written down in the voyage's log (voyage.deeds): it counts once she gets home with it.
 * A captain who is sunk, or still on the chart when time runs out, has nothing to show for what she did, the same as
 * for the plunder in her hold. When she gets out, the log is banked on her captain's contracts (bankDeeds). A deed
 * done at home (a part fitted in the ledger) is banked at once.
 */

/** Every deed there is, and what it means. */
export const DEEDS = Object.freeze({
  sink_merchant: 'a merchant ship sunk',
  sink_pirate: 'a pirate sunk',
  sink_navy: 'a warship sunk',
  board: 'a ship captured by boarding',
  prize_home: 'a captured ship brought home',
  treasure: 'the treasure galleon taken or sunk',
  raid_fort: 'a fort or outpost raided',
  raid_castle: 'a castle raided',
  raid_town: 'a town raided',
  raid_village: 'a village raided',
  explore: 'a town or village explored',
  recruit: 'a crew member recruited at sea',
  salvage: 'a wreck salvaged',
  search: 'a sunken ship’s crate searched',
  escape: 'home from a voyage',
  escape_sound: 'home from a voyage with the hull above 50%',
  escape_full: 'home from a voyage with the hold half full',
  escape_rich: 'home from a voyage with 400 gold or more',
  mod: 'a part fitted to a gun or equipment',
});

/** What kind of ship she was, for the deeds of sinking her: null for one that counts for nothing (a captain's, a prize). */
export function shipKind(ship) {
  if (!ship || ship.owner) return null;
  const role = ship.ai?.role;
  if (ship.ai?.treasure || ship.treasure) return 'treasure';
  if (role === 'trader') return 'merchant';
  if (role === 'navy' || role === 'escort') return 'navy';
  if (role === 'raider') return 'pirate';
  return null;
}

/** Write a deed down: in her voyage's log at sea, or straight onto her contracts at home. */
export function deed(p, kind, n = 1) {
  if (!p || !Object.hasOwn(DEEDS, kind) || !(n > 0)) return;
  const v = p.voyage;
  if (v && !v.done) { const log = (v.deeds ||= {}); log[kind] = (log[kind] || 0) + n; return; }
  bankDeeds(p.profile, { [kind]: n });
}

/**
 * Count deeds on a captain's contracts: each contract that is open with a trader and asks for that deed comes on by
 * as many as there are, up to what it asks. Returns the contracts this finished, as [trader, contract].
 */
export function bankDeeds(profile, deeds) {
  const done = [];
  for (const [id, st] of Object.entries(profile?.traders || {})) {
    for (const c of st.active || []) {
      const want = contractById(c.id);
      if (!want || !deeds[want.deed]) continue;
      const was = c.have;
      c.have = Math.min(want.n, c.have + deeds[want.deed]);
      if (was < want.n && c.have >= want.n) done.push([id, want]);
    }
  }
  return done;
}

// filled in by src/sim/traders.js, which holds the contracts (it imports this module, so the lookup is handed over)
let contractById = () => null;
export function setContracts(lookup) { contractById = lookup; }
