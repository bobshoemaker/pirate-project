/**
 * The Tally: the public record of each side's captains (docs/content/PC-008-sides-and-notoriety.md, step 5).
 *
 * Three lists, worked out from the saved profiles (server/server.js) once a minute:
 *   - the Crown's roll: captains sworn to the Crown, by the Crown standing they have earned this season;
 *   - the Brethren's roll: captains who signed the Articles, by their Brethren standing this season;
 *   - the Crown's wanted list: the most notorious captains now (Wanted and Most Wanted), with their bounties.
 * Only captains with an account are ranked (a guest's name is a throwaway), and none who has used a debug order, none
 * with a name the filter turns down, and none the owner has hidden (server/data/tally-hidden.json: names or uids).
 * A captain can keep her name off the public web page (/tally, home/tally.html), and still see her place in the cove.
 *
 * At a season's end the top captain of each roll is given that season's title (sides.js SEASON_TITLES), to keep. A
 * profile in play when that happens gets it the next time it is loaded (pendingHonors).
 */
import { SIDES, TIERS, seasonOf, seasonEnds, tierOf, bountyOf, titleOf, SEASON_TITLES } from '../src/sim/sides.js';

export const TALLY_SIZE = 20;
const WANTED_AT = TIERS.find((t) => t.name === 'Wanted').at;     // the wanted list: Wanted and Most Wanted

/** Words no name on a public page may hold. Small on purpose: the owner hides the rest by hand. */
const BAD = ['fuck', 'shit', 'cunt', 'nigg', 'fag', 'rape', 'nazi', 'hitler', 'whore', 'slut', 'retard', 'kike', 'spic', 'chink', 'cock', 'dick', 'pussy', 'bitch'];
export function cleanName(name) {
  const flat = String(name || '').toLowerCase().replace(/[^a-z]/g, '').replace(/0/g, 'o');
  return !BAD.some((w) => flat.includes(w));
}

/** Is this captain one to rank? */
function ranked(token, prof, { owns, hidden }) {
  if (!prof?.sides || prof.sides.v !== 1 || prof.sides.debug) return false;
  if (!owns(token)) return false;
  if (hidden.has(prof.uid) || hidden.has(String(prof.name || '').toLowerCase())) return false;
  return cleanName(prof.name);
}

/**
 * The lists, in full (every ranked captain), for one season. profiles: token -> profile. owns(token): whether an
 * account owns it. hidden: a Set of uids and lower-cased names. Returns { season, ends, crown, pirate, wanted }, each
 * list of { uid, name, title, standing | notoriety, ... } in order.
 */
export function buildTally(profiles, { owns = () => true, hidden = new Set(), now = Date.now(), season = seasonOf(now) } = {}) {
  const out = { season, ends: seasonEnds(season), crown: [], pirate: [], wanted: [] };
  for (const [token, prof] of Object.entries(profiles || {})) {
    if (!ranked(token, prof, { owns, hidden })) continue;
    const S = prof.sides, web = !S.hideWeb;
    const row = { uid: prof.uid, name: prof.name, title: titleOf(prof), web };
    const mine = S.season?.id === season ? S.season : null;
    if (SIDES.includes(prof.faction) && mine && mine[prof.faction] > 0) out[prof.faction].push({ ...row, standing: mine[prof.faction] });
    if (S.notoriety >= WANTED_AT) out.wanted.push({ ...row, side: prof.faction, notoriety: S.notoriety, tier: tierOf(S.notoriety).name, bounty: bountyOf(prof) });
  }
  out.crown.sort((a, b) => b.standing - a.standing || a.name.localeCompare(b.name));
  out.pirate.sort((a, b) => b.standing - a.standing || a.name.localeCompare(b.name));
  out.wanted.sort((a, b) => b.notoriety - a.notoriety || a.name.localeCompare(b.name));
  for (const k of ['crown', 'pirate', 'wanted']) out[k].forEach((r, i) => { r.rank = i + 1; });
  return out;
}

const shown = (r) => { const { uid, web, ...rest } = r; return rest; };

/** What the public web page gets: the top of each list, without anyone who keeps off it, and nothing private. */
export function publicTally(full) {
  const top = (list) => list.filter((r) => r.web).slice(0, TALLY_SIZE).map(shown);
  return { season: full.season, ends: full.ends, crown: top(full.crown), pirate: top(full.pirate), wanted: top(full.wanted) };
}

/** What the notice board in a captain's cove shows her: the top of each list, and her own place in each if lower down. */
export function boardFor(full, uid) {
  const part = (list) => {
    const top = list.slice(0, TALLY_SIZE).map((r) => ({ ...shown(r), me: r.uid === uid }));
    const at = list.find((r) => r.uid === uid);
    return { top, me: at && at.rank > TALLY_SIZE ? { ...shown(at), me: true } : null, count: list.length };
  };
  return { season: full.season, ends: full.ends, crown: part(full.crown), pirate: part(full.pirate), wanted: part(full.wanted) };
}

/**
 * Crown the top of each roll of every season that has ended since `last` (the last season crowned). Returns
 * { last, honors: [{ uid, title, side, season }] } for the server to hand out (pendingHonors).
 */
export function crownSeasons(profiles, { owns = () => true, hidden = new Set(), now = Date.now(), last = 0 } = {}) {
  const current = seasonOf(now), honors = [];
  // the first time, only the season just ended: no crowning of seasons from before the Tally
  for (let s = Math.max(last + 1, current - 1); s < current; s++) {
    const t = buildTally(profiles, { owns, hidden, now, season: s });
    for (const side of SIDES) {
      const top = t[side][0];
      if (top) honors.push({ uid: top.uid, title: SEASON_TITLES[side], side, season: s });
    }
  }
  return { last: Math.max(last, current - 1), honors };
}

/** Hand a profile the season titles waiting for it. pending: uid -> [honor]. Returns whether any were given. */
export function giveHonors(profile, pending) {
  const list = profile?.uid && pending[profile.uid];
  if (!list?.length || !profile.sides) return false;
  for (const h of list) if (!profile.sides.honors.some((o) => o.season === h.season && o.side === h.side)) profile.sides.honors.push(h);
  delete pending[profile.uid];
  return true;
}
