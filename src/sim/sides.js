/**
 * Sides, standing and notoriety (docs/content/PC-008-sides-and-notoriety.md).
 *
 * A captain sails Unaligned, as a Crown privateer or as one of the Brethren of the Coast. She takes a side at home,
 * from the Crown's agent (a fee, or a letter of marque she found) or the Brethren's agent (a fee), and can go
 * back to Unaligned for nothing. On a voyage the garrison, its navy and its forts stand for the Crown:
 *   - a Crown privateer is let alone by them, unless she turns outlaw by attacking a merchantman, the navy, a fort or
 *     a town, which she stays for the rest of that voyage (World.struck, Voyage.hitSite, Voyage.land);
 *   - the Brethren's raiders let one of their own alone, and the fences at home pay her more for plunder (FENCE_BONUS);
 *   - an Unaligned captain has every target and no friends.
 *
 * Standing: what she does at sea moves her standing with both sides at once (STANDING), and it stays even if she is
 * sunk afterward. It counts toward the season too (the Tally, server/tally.js), and earns titles with her own side.
 *
 * Notoriety (0 to 100): how much the Crown wants her dead. It is slow on purpose, the work of many voyages. Her crimes on
 * a voyage (CRIME) are only reported once she gets home with them, and no more than NOTORIETY.cap of them a voyage, less
 * the more notorious she is already (gain). Being sunk costs her a little of it, being sunk by a captain who claims her
 * bounty more, and a quiet voyage a point. Enough of it, and the Crown sends hunters after her (Voyage.updateHunters) and
 * puts a price on her head that another captain is paid in coin in his hold when he sinks her (claimBounty).
 */
import { ITEMS, takeLots } from './inventory.js';

export const SIDES = Object.freeze(['crown', 'pirate']);
export const JOIN_FEE = 300;                  // gold to take a side, or a letter of marque for the Crown
export const LETTER = 'letter_marque';        // the rare find (src/sim/rares.js) the Crown's agent takes for the fee
export const FENCE_BONUS = 0.1;               // more for plunder sold at home, for one of the Brethren

/** What each deed does to her standing: [Crown, Brethren]. */
export const STANDING = Object.freeze({
  sink_pirate: [4, -2],                       // a raider sunk or taken
  sink_merchant: [-3, 3],                     // a merchantman sunk or taken
  sink_navy: [-5, 4],                         // a warship of the garrison sunk or taken (patrol, escort or hunter)
  treasure: [-4, 6],                          // the treasure galleon
  raid_fort: [-6, 5],                         // a fort, outpost or castle carried
  raid_town: [-6, 5],                         // a town or village sacked
  sink_wanted: [6, 0],                        // a captain with a price on her head sunk
});
/** What each deed is worth as a crime, toward notoriety (counted when she gets home, NOTORIETY.cap at most a voyage). */
export const CRIME = Object.freeze({ sink_merchant: 1, sink_navy: 2, treasure: 2, raid_fort: 3, raid_town: 2 });
/** How notoriety moves. See gain() and the module comment. Tuned so Most Wanted is the work of dozens of voyages. */
export const NOTORIETY = Object.freeze({ max: 100, cap: 4, slow: 175, sunk: 2, quiet: 1, claimed: 10, pause: 3 });
/**
 * What the Crown does about her at each level. hunters: how many it sends, heaviest first; bounty: the price on her head.
 */
export const TIERS = Object.freeze([
  { at: 0, name: null, hunters: 0, bounty: 0 },
  { at: 25, name: 'Noticed', hunters: 1, bounty: 0 },
  { at: 50, name: 'Wanted', hunters: 2, bounty: 300 },
  { at: 75, name: 'Most Wanted', hunters: 3, bounty: 600 },
]);
/** Who can cash a bounty, and how much of it: the Crown pays its own in full, an Unaligned captain half, a pirate nothing. */
export const BOUNTY_SHARE = Object.freeze({ crown: 1, none: 0.5, pirate: 0 });
export const RAIDER_BOUNTY = 40;              // the Crown's prize money for a raider sunk or taken by a privateer
export const CLAIM_GAP = 24 * 3600 * 1000;    // one captain claims the same wanted captain at most once a day
export const PARDON_GOLD = 10;                // a point of notoriety, at the Crown's agent (less with Crown standing)

/** Titles: earned with the side she is sworn to, by her standing with it. */
export const TITLES = Object.freeze({
  crown: [[0, 'Privateer'], [50, 'Commissioned Captain'], [150, 'Commodore'], [300, 'Scourge of the Brethren']],
  pirate: [[0, 'Sea Rover'], [50, 'Buccaneer'], [150, 'Sea Wolf'], [300, 'Terror of the Main']],
});
/** The title the top captain of each side's roll gets at a season's end, to keep. */
export const SEASON_TITLES = Object.freeze({ crown: 'Admiral of the Privateers', pirate: 'Captain of the Coast' });
export const SEASON_DAYS = 28;
export const SEASON_START = Date.UTC(2026, 11, 1);
const DAY = 24 * 3600 * 1000;

/** The season a time falls in: 1 from SEASON_START, SEASON_DAYS each. */
export const seasonOf = (now = Date.now()) => Math.max(1, Math.floor((now - SEASON_START) / (SEASON_DAYS * DAY)) + 1);
/** When a season ends, as a time. */
export const seasonEnds = (id) => SEASON_START + id * SEASON_DAYS * DAY;
export const sideName = (f) => (f === 'crown' ? 'the Crown' : f === 'pirate' ? 'the Brethren' : 'no side');

/**
 * A captain's sides record, made the first time (and old saves' sides reset: before this, a side could only be taken at
 * a port of the closed Caribbean, and an old 'pirate' save was let alone by every raider on a voyage).
 */
export function initSides(profile, now = Date.now()) {
  if (!profile) return null;
  if (!profile.sides || profile.sides.v !== 1) {
    profile.faction = 'none';
    profile.standing = { crown: 0, pirate: 0 };
    profile.sides = { v: 1, notoriety: 0, season: { id: seasonOf(now), crown: 0, pirate: 0 }, honors: [], title: null, pause: 0, claims: {}, log: [] };
  }
  const S = profile.sides;
  if (!SIDES.includes(profile.faction)) profile.faction = 'none';
  profile.standing = { crown: Number(profile.standing?.crown) || 0, pirate: Number(profile.standing?.pirate) || 0 };
  S.notoriety = clamp(Number(S.notoriety) || 0, 0, NOTORIETY.max);
  S.honors = Array.isArray(S.honors) ? S.honors : [];
  S.claims ||= {};
  S.log = Array.isArray(S.log) ? S.log.slice(0, LOG_MAX) : [];
  S.pause = Math.max(0, S.pause | 0);
  rollSeason(profile, now);
  return S;
}
const LOG_MAX = 12;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A new season: what she earned in the last one is left behind (the server crowns its top captains first: server/tally.js). */
export function rollSeason(profile, now = Date.now()) {
  const S = profile.sides, id = seasonOf(now);
  if (!S.season || S.season.id !== id) S.season = { id, crown: 0, pirate: 0 };
}

/** The level of notoriety she is at: one of TIERS. */
export function tierOf(n) {
  let t = TIERS[0];
  for (const x of TIERS) if (n >= x.at) t = x;
  return t;
}
/** The price on her head now: none while a claim on her is fresh (NOTORIETY.pause voyages). */
export const bountyOf = (profile) => (profile?.sides?.pause > 0 ? 0 : tierOf(profile?.sides?.notoriety || 0).bounty);

/** What a voyage's crimes add to her notoriety once she is home with them: less the more notorious she is already. */
export function gain(n, crimes) {
  return Math.min(NOTORIETY.cap, crimes) * Math.max(0, 1 - n / NOTORIETY.slow);
}

/** Write a line in her record of what moved her standing and notoriety (shown in the ledger and after a voyage). */
function note(profile, text, now) {
  const S = profile.sides;
  S.log.unshift({ at: now, text });
  if (S.log.length > LOG_MAX) S.log.length = LOG_MAX;
}

const signed = (v) => (v > 0 ? '+' + v : String(v));

/**
 * A deed that moves her standing (a key of STANDING), at once; on a voyage it is also written down as a crime, toward
 * the notoriety she will be reported for when she gets home. what: the words for it ("sank the Mary Rose").
 * Returns the change, [Crown, Brethren].
 */
export function sideDeed(p, kind, what = '', now = Date.now()) {
  const prof = p?.profile, d = STANDING[kind];
  if (!prof || !d) return null;
  initSides(prof, now);
  const S = prof.sides;
  prof.standing.crown += d[0];
  prof.standing.pirate += d[1];
  S.season.crown = Math.max(0, S.season.crown + d[0]);
  S.season.pirate = Math.max(0, S.season.pirate + d[1]);
  const parts = [d[0] && `${signed(d[0])} Crown`, d[1] && `${signed(d[1])} Brethren`].filter(Boolean).join(', ');
  const line = `${parts}${what ? `: ${what}` : ''}`;
  note(prof, line, now);
  const v = p.voyage;
  if (v && !v.done) {
    (v.sides ||= []).push(line);
    if (CRIME[kind]) v.crimes = (v.crimes || 0) + CRIME[kind];
  }
  return d;
}

/**
 * Her voyage is over: the crimes she got home with are reported, and notoriety moves (see the module comment).
 * Returns { was, now, change } for the voyage's end screen.
 */
export function bankNotoriety(p, result, now = Date.now()) {
  const prof = p?.profile;
  if (!prof) return null;
  initSides(prof, now);
  const S = prof.sides, v = p.voyage || {}, was = S.notoriety, crimes = v.crimes || 0;
  if (result === 'escaped') {
    S.notoriety = crimes > 0 ? S.notoriety + gain(S.notoriety, crimes) : S.notoriety - NOTORIETY.quiet;
    if (crimes > 0 && S.pause > 0) S.pause--;
  } else {
    S.notoriety -= NOTORIETY.sunk;
  }
  S.notoriety = clamp(Math.round(S.notoriety * 10) / 10, 0, NOTORIETY.max);
  const change = Math.round((S.notoriety - was) * 10) / 10;
  if (change) note(prof, `${signed(change)} notoriety: ${result === 'escaped' ? (crimes ? 'word of your voyage reaches the Crown' : 'a quiet voyage') : 'you were sunk'}`, now);
  const before = tierOf(was), after = tierOf(S.notoriety);
  return { was, now: S.notoriety, change, tier: after.name, rose: after.at > before.at ? after.name : null };
}

/**
 * She sank a captain: the Crown pays what is on that captain's head, to her side's share (BOUNTY_SHARE), unless she
 * claimed this one in the last day or they set out together. Returns the gold, or 0. The victim's notoriety falls, and
 * no bounty is set on her again for NOTORIETY.pause voyages with crimes.
 */
export function claimBounty(killer, victim, now = Date.now()) {
  const kp = killer?.profile, vp = victim?.profile;
  if (!kp || !vp || kp === vp) return { gold: 0 };
  initSides(kp, now); initSides(vp, now);
  const bounty = bountyOf(vp);
  if (!bounty) return { gold: 0 };
  const together = killer.voyage?.party && killer.voyage.party === victim.voyage?.party;
  const last = kp.sides.claims[vp.uid] || 0;
  if (together) return { gold: 0, why: 'You set out together: the Crown pays nothing for that' };
  if (now - last < CLAIM_GAP) return { gold: 0, why: 'You claimed that bounty lately: the Crown pays once a day' };
  const share = BOUNTY_SHARE[kp.faction] ?? 0;
  // the claim stands whoever sank her: her notoriety falls and the price is off her head for a while
  vp.sides.notoriety = clamp(vp.sides.notoriety - NOTORIETY.claimed, 0, NOTORIETY.max);
  vp.sides.pause = NOTORIETY.pause;
  note(vp, `-${NOTORIETY.claimed} notoriety: the bounty on you was claimed by ${kp.name}`, now);
  if (!share) return { gold: 0, why: 'The Crown pays no bounty to the Brethren' };
  kp.sides.claims[vp.uid] = now;
  for (const [uid, at] of Object.entries(kp.sides.claims)) if (now - at > CLAIM_GAP) delete kp.sides.claims[uid];
  return { gold: Math.round(bounty * share), bounty };
}

/** Every title she may show: those of her side her standing has earned, and the season titles she has won. */
export function titlesOf(profile) {
  const out = [];
  const f = profile?.faction;
  if (SIDES.includes(f)) for (const [at, name] of TITLES[f]) if ((profile.standing?.[f] || 0) >= at) out.push(name);
  for (const h of profile?.sides?.honors || []) if (!out.includes(h.title)) out.push(h.title);
  return out;
}
/** The title she shows: the one she chose if she still has it, else her best. */
export function titleOf(profile) {
  const all = titlesOf(profile);
  const chosen = profile?.sides?.title;
  if (chosen && all.includes(chosen)) return chosen;
  const f = profile?.faction;
  const ranked = SIDES.includes(f) ? all.filter((t) => TITLES[f].some(([, n]) => n === t)) : [];
  return ranked[ranked.length - 1] || all[0] || null;
}
/** The next title of her side and how far off it is: { name, at, from } or null. */
export function nextTitle(profile) {
  const f = profile?.faction;
  if (!SIDES.includes(f)) return null;
  const have = profile.standing?.[f] || 0, list = TITLES[f];
  const i = list.findIndex(([at]) => at > have);
  if (i < 0) return null;
  return { name: list[i][1], at: list[i][0], from: list[i - 1]?.[0] ?? 0 };
}

/** What a pardon costs: the gold for each point of notoriety, less with standing with the Crown (half at the least). */
export function pardonPrice(profile, points) {
  const off = clamp((profile?.standing?.crown || 0) / 400, 0, 0.5);
  return Math.ceil(points * PARDON_GOLD * (1 - off));
}

/** What the browser shows of her sides: her own, in the top bar's badge, the ledger and the cove. */
export function sidesSummary(profile, now = Date.now()) {
  initSides(profile, now);
  const S = profile.sides, t = tierOf(S.notoriety);
  return {
    faction: profile.faction, standing: { ...profile.standing }, season: { ...S.season, ends: seasonEnds(S.season.id) },
    notoriety: S.notoriety, tier: t.name, bounty: bountyOf(profile), hunters: t.hunters, pause: S.pause,
    title: titleOf(profile), titles: titlesOf(profile), next: nextTitle(profile), honors: S.honors.slice(),
    log: S.log.slice(0, 8), hideWeb: !!S.hideWeb, pardon: pardonPrice(profile, Math.ceil(S.notoriety)),
  };
}

/**
 * Her orders about sides, given at home (World.command 'side'):
 *   { do: 'join', side: 'crown' | 'pirate', letter }   take a side, for JOIN_FEE or (the Crown) a letter of marque
 *   { do: 'leave' }                                     go back to Unaligned, for nothing
 *   { do: 'pardon', points }                           buy notoriety off at the Crown's agent (not one of the Brethren)
 *   { do: 'title', title }                             the title she shows
 *   { do: 'web', hide }                                keep her name off the Tally's public web page
 */
export function sideCommand(p, msg, say, now = Date.now()) {
  const prof = p.profile;
  initSides(prof, now);
  const S = prof.sides;
  if (msg.do === 'title') {
    if (msg.title !== null && !titlesOf(prof).includes(msg.title)) return say('You have not earned that title');
    S.title = msg.title || null;
    return say(msg.title ? `You are known as ${msg.title}` : 'You show your best title');
  }
  if (msg.do === 'web') { S.hideWeb = !!msg.hide; return say(S.hideWeb ? 'Your name is kept off the public Tally page' : 'Your name shows on the public Tally page'); }
  if (!p.inside) return say('That is done at home');
  if (msg.do === 'join') {
    const f = msg.side;
    if (!SIDES.includes(f)) return say('No such side');
    if (prof.faction === f) return say('You already sail for them');
    const inv = prof.inventory;
    const letter = f === 'crown' && msg.letter && (inv?.stash?.[LETTER] || 0) > 0;
    if (msg.letter && !letter) return say('You have no letter of marque in your stash');
    if (!letter && prof.gold < JOIN_FEE) return say(`That costs ${JOIN_FEE} gold`);
    if (letter) takeLots(inv, 'stash', LETTER, 1);
    else prof.gold -= JOIN_FEE;
    const was = prof.faction;
    if (SIDES.includes(was)) {
      prof.standing[was] = Math.min(0, prof.standing[was]);
      S.season[was] = 0;
    }
    prof.faction = f;
    S.title = null;
    note(prof, f === 'crown' ? 'You took the Crown’s letter of marque' : 'You signed the Articles', now);
    return say(f === 'crown' ? `You hold the Crown’s letter of marque${letter ? `, the ${ITEMS[LETTER].name.toLowerCase()} you found made out in your name` : ''}` : 'You have signed the Articles');
  }
  if (msg.do === 'leave') {
    const was = prof.faction;
    if (!SIDES.includes(was)) return say('You sail for no side');
    prof.standing[was] = Math.min(0, prof.standing[was]);
    S.season[was] = 0;
    prof.faction = 'none';
    S.title = null;
    note(prof, `You left ${sideName(was)}`, now);
    return say(`You no longer sail for ${sideName(was)}`);
  }
  if (msg.do === 'pardon') {
    if (prof.faction === 'pirate') return say('The Crown pardons none of the Brethren');
    const points = Math.min(Math.ceil(S.notoriety), Math.max(1, Math.floor(Number(msg.points) || Math.ceil(S.notoriety))));
    if (!(S.notoriety > 0)) return say('The Crown has nothing against you');
    const cost = pardonPrice(prof, points);
    if (prof.gold < cost) return say(`A pardon for that costs ${cost} gold`);
    prof.gold -= cost;
    S.notoriety = clamp(Math.round((S.notoriety - points) * 10) / 10, 0, NOTORIETY.max);
    note(prof, `-${points} notoriety: a pardon bought for ${cost} gold`, now);
    return say(`Pardoned for ${cost} gold`);
  }
  return say('No such order');
}

// The Tally is kept by the server (server/tally.js), which hands over a way to look up a captain's notice board here, so
// the simulation can answer her order for it. Offline there is none.
let tallySource = null;
export function setTallySource(fn) { tallySource = fn; }
/** The notice board for a captain (by uid): the top of each list and her own place, or null offline. */
export const tallyFor = (uid) => (tallySource ? tallySource(uid) : null);

/** A captain who has used a debug order is never ranked on the Tally. */
export function markDebug(profile) {
  if (!profile) return;
  initSides(profile);
  profile.sides.debug = true;
}
