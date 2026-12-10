/**
 * Where a captain hails from. Chosen when a captain first comes aboard (and
 * changeable on the opening chart): it gives their captain a voice of their
 * own, an accent from home, and the port they call home in their story. It is
 * not a side: a Spaniard may hold the Crown's letter of marque or sign the
 * Articles like anyone else (see src/sim/factions.js). The Brethren of the
 * Coast were as mixed a company as ever sailed.
 *
 * Each id matches a set of captain lines in assets/sfx (vo_fire.spanish and so
 * on, made by tools/build_sfx.py).
 */
export const ORIGINS = {
  navy: {
    name: 'Royal Navy', home: 'Portsmouth', flag: 'red',
    blurb: 'A King’s officer, bred to the quarterdeck. Crisp, proper, and used to being obeyed.',
  },
  cockney: {
    name: 'London docks', home: 'Wapping', flag: 'red',
    blurb: 'Raised on the Thames among lightermen and thieves. Quick of tongue and quicker with a blade.',
  },
  westcountry: {
    name: 'West Country', home: 'Bideford, Devon', flag: 'red',
    blurb: 'From the same Devon harbours as Drake and Raleigh. Salt in the blood and a roar to match.',
  },
  colonial: {
    name: 'The colonies', home: 'Boston', flag: 'colonial',
    blurb: 'New World British, born across the ocean. Plain-spoken, stubborn, and nobody’s servant.',
  },
  spanish: {
    name: 'Spain', home: 'Cádiz', flag: 'spain',
    blurb: 'From the treasure fleets’ home port. These waters were Spain’s first, and you mean to remind them.',
  },
  french: {
    name: 'France', home: 'Saint-Malo', flag: 'france',
    blurb: 'Out of the corsairs’ city on the Breton coast. Daring, dashing and rarely short of an answer.',
  },
};

/** The captain's voice, chosen with the origin: a man's or a woman's. */
export const VOICE = { m: 'A man', f: 'A woman' };
export const voiceOf = (v) => (v === 'f' ? 'f' : 'm');

/** An origin id as given, or null if it isn't one. */
export const origin = (id) => (typeof id === 'string' && Object.hasOwn(ORIGINS, id) ? id : null);
