/**
 * Rare finds: curiosities that turn up now and then, each only in one kind of place. No trader asks for them by name.
 * One of the five at the hideout wants each, and pays its full price for it (more at their higher tiers) and twice
 * the reputation a trade good earns. Which one is for the captain to find out: the description is the clue, and
 * showing it to a trader says whether they want it. Old Tom will fence any of them, for little (RARE_FENCE). What a
 * captain has found out is kept on her profile (profile.rares: known buyers, and traders who said no).
 *
 * This module is a leaf: src/sim/inventory.js adds RARE_ITEMS to its items, src/sim/traders.js deals in them, and the
 * places hand them out with rareFind(). Their pictures: tools/build_rares.py.
 */

/** Where rare finds come from, and how likely a find is there: the share of holds, raids or parties that turn one up. */
export const RARE_PLACES = Object.freeze({
  merchant: { name: 'merchantmen’s holds', chance: 0.12 },
  warship: { name: 'warships’ holds', chance: 0.18 },
  pirate: { name: 'pirates’ holds', chance: 0.15 },
  galleon: { name: 'the treasure galleon', chance: 1 },
  wreck: { name: 'derelict wrecks', chance: 0.22 },
  fort: { name: 'forts and outposts', chance: 0.35 },
  castle: { name: 'castles', chance: 0.5 },
  town: { name: 'sacked towns', chance: 0.4 },
  village: { name: 'raided villages', chance: 0.35 },
  market: { name: 'parties exploring ashore', chance: 0.08 },
});

/** The share of a rare find's price Old Tom gives for one he only fences. */
export const RARE_FENCE = 0.4;
/** Gold of price to a point of reputation, for a rare find sold to the trader who wants it (a trade good: 10). */
export const RARE_REP_GOLD = 5;

const rare = (name, buyer, from, price, size, weight, description) => Object.freeze({ name, buyer, from, price, size, weight, description });
/** Every rare find: who wants it (never shown until found out), where it is found, and what it says about itself. */
export const RARES = Object.freeze({
  // Mara Vane, the shipwright and gunsmith
  gun_mold: rare('Gun founder’s mold', 'mara', 'fort', 180, [2, 1], 30, 'A clay-and-iron mold for casting a small gun, taken from a fort’s armory. Useless to anyone who doesn’t cast guns.'),
  fine_gunlock: rare('Fine gunlock', 'mara', 'warship', 160, [1, 1], 4, 'A flintlock for firing a great gun, made by a master: the flint strikes true every time. Someone who fits out a ship’s guns would know its worth.'),
  half_model: rare('Builder’s half model', 'mara', 'town', 150, [2, 1], 6, 'Half a hull carved in pear wood, in layers that come apart: a builder takes the lines of a ship from it.'),
  caulking_irons: rare('Caulker’s irons', 'mara', 'wreck', 90, [1, 1], 10, 'A roll of chisels for driving oakum into a ship’s seams, worn bright with use. For whoever keeps hulls tight.'),
  oak_knee: rare('Live oak knee', 'mara', 'village', 120, [2, 1], 28, 'A crook of live oak grown in just the right bend, cut by islanders who knew what it was for. It braces a deck beam to a ship’s side.'),
  foundry_drawings: rare('Foundry drawings', 'mara', 'castle', 260, [1, 1], 2, 'Plans for a new long gun, rolled and sealed for the governor. A gunsmith would give a lot to read them.'),
  ship_bottle: rare('Ship in a bottle', 'mara', 'pirate', 110, [2, 1], 4, 'A tiny ship rigged inside a bottle, every spar true to life. Only someone who builds the real thing would value the work in it.'),
  // Inez Salcedo, the quartermaster
  fever_bark: rare('Fever bark', 'inez', 'village', 140, [1, 1], 5, 'Bitter bark from the hills, ground and taken against the shaking fever. Whoever stocks a ship’s stores would want it.'),
  saffron: rare('Saffron casket', 'inez', 'merchant', 200, [1, 1], 2, 'A small locked casket of saffron threads, worth more than its weight in silver to someone who stocks a galley.'),
  purser_ledger: rare('Purser’s ledger', 'inez', 'warship', 110, [1, 1], 3, 'A navy purser’s accounts: every cask of beef, every bag of biscuit, and what it cost. Someone who keeps stores could use the prices.'),
  bone_saw: rare('Surgeon’s saw', 'inez', 'pirate', 100, [2, 1], 6, 'A fine steel saw from a surgeon’s case, with a bone handle. For whoever fills the medicine chests.'),
  vanilla: rare('Vanilla pods', 'inez', 'market', 130, [1, 1], 2, 'Black pods of vanilla, cured slowly in the sun and tied in a bundle. A cook’s treasure.'),
  dripstone: rare('Dripstone filter', 'inez', 'fort', 90, [1, 1], 20, 'A carved stone bowl that drips foul water through clean. A garrison drank from it; a ship’s stores could use it.'),
  // Elias Rook, the fleet broker
  ship_register: rare('Ship’s register', 'elias', 'merchant', 150, [1, 1], 2, 'A merchantman’s papers: her name, her owners, her port. With them a ship can be sold as if she had never been taken.'),
  letter_marque: rare('Letter of marque', 'elias', 'warship', 240, [1, 1], 1, 'A commission, signed and sealed, letting a ship take prizes in the king’s name. Someone who deals in ships could make a captured one legal.'),
  porcelain: rare('Porcelain vase', 'elias', 'galleon', 300, [1, 1], 4, 'Blue and white porcelain from the far side of the world, packed in straw. Fine wares, for buyers with money.'),
  rutter: rare('Pilot’s rutter', 'elias', 'castle', 320, [1, 1], 2, 'A secret book of sailing directions: the soundings, marks and currents of the galleon route. Whoever deals in ships and voyages would pay well.'),
  ambergris: rare('Ambergris', 'elias', 'wreck', 280, [1, 1], 4, 'A waxy gray lump washed up in a wreck, smelling of the sea. Perfumers abroad pay a fortune; a dealer in fine wares knows them.'),
  backstaff: rare('Backstaff', 'elias', 'town', 190, [2, 1], 4, 'A navigator’s backstaff of boxwood and brass, for taking the sun’s height with your back to it. A fine instrument for whoever fits out a ship to sell.'),
  jade_chess: rare('Jade chess set', 'elias', 'galleon', 280, [2, 1], 8, 'A chess set carved in green and white jade, in a lacquered box. A rich man’s toy, for a buyer with rich clients.'),
  // Nessa Bell, the crew recruiter
  officer_sword: rare('Officer’s sword', 'nessa', 'warship', 170, [3, 1], 5, 'A navy officer’s sword with a gilt hilt. Fighting men follow whoever carries one; someone who hires them would know.'),
  bosun_call: rare('Silver bosun’s call', 'nessa', 'merchant', 110, [1, 1], 1, 'The bosun’s silver whistle, on its chain: every order on deck is piped with it. For someone who finds hands for ships.'),
  ship_articles: rare('Ship’s articles', 'nessa', 'pirate', 120, [1, 1], 1, 'A pirate crew’s articles, signed and marked by every man: their shares, their rules, their names. Whoever signs on men would want to see them.'),
  tattoo_needles: rare('Tattooer’s needles', 'nessa', 'village', 80, [1, 1], 1, 'Bone needles and a pot of soot ink, wrapped in cloth. Sailors line up for them.'),
  bone_dice: rare('Bone dice and cup', 'nessa', 'market', 70, [1, 1], 1, 'A leather cup and a pair of loaded bone dice. A crew between voyages would play for anything.'),
  recruiting_drum: rare('Recruiting drum', 'nessa', 'fort', 100, [2, 2], 12, 'A garrison’s painted drum, beaten in the square to call young men to sign. Someone who signs on crews could use it.'),
  // Old Tom, the fence
  crucifix: rare('Jeweled crucifix', 'tom', 'castle', 340, [1, 1], 3, 'Gold, set with rubies, from a castle chapel. No honest buyer would touch it; a fence asks no questions.'),
  black_pearl: rare('Black pearl', 'tom', 'market', 260, [1, 1], 1, 'A single black pearl as big as a pea, bought from a diver for less than it is worth. The kind of thing that is sold quietly.'),
  narwhal_tusk: rare('Narwhal tusk', 'tom', 'wreck', 300, [3, 1], 10, 'A long spiral of ivory, sold in far ports as a unicorn’s horn. Odd enough that only a dealer in odd things will take it.'),
  snuffbox: rare('Gold snuffbox', 'tom', 'town', 220, [1, 1], 1, 'A merchant’s gold snuffbox with his initials on the lid. Engraved, it can only be sold quietly.'),
  governor_seal: rare('Governor’s seal', 'tom', 'galleon', 260, [1, 1], 2, 'The silver seal of a colony’s governor, for stamping his orders. Somebody who forges papers would pay for it.'),
  signet_ring: rare('Signet ring', 'tom', 'pirate', 180, [1, 1], 1, 'A gold ring with a family’s crest, cut for sealing letters. Taken from someone who did not give it up; sold where no one asks.'),
});

/** The rare finds as items (src/sim/inventory.js): trade goods of a kind, kind 'loot', marked rare. */
export const RARE_ITEMS = Object.freeze(Object.fromEntries(Object.entries(RARES).map(([id, r]) =>
  [id, Object.freeze({ name: r.name, kind: 'loot', rare: true, size: r.size, weight: r.weight, price: r.price, icon: id, description: r.description })])));

export const isRare = (id) => typeof id === 'string' && Object.hasOwn(RARES, id);
/** What is found at a place. */
export const raresAt = (place) => Object.keys(RARES).filter((id) => RARES[id].from === place);

/** A rare find at a place, or null: rolled once against the place's chance. */
export function rareFind(place, roll = Math.random) {
  const at = Object.hasOwn(RARE_PLACES, place) ? raresAt(place) : [];
  if (!at.length || !(roll() < RARE_PLACES[place].chance)) return null;
  return at[Math.min(at.length - 1, Math.floor(roll() * at.length))];
}

/** A captain's notes on the rare finds, cleaned from what was saved: { known: { id: trader }, tried: { id: [traders] } }. */
export function rareNotes(saved, traders) {
  const known = {}, tried = {};
  for (const [id, t] of Object.entries(saved?.known || {})) if (isRare(id) && RARES[id].buyer === t) known[id] = t;
  for (const [id, list] of Object.entries(saved?.tried || {})) {
    if (!isRare(id) || known[id] || !Array.isArray(list)) continue;
    const no = [...new Set(list)].filter((t) => traders.includes(t) && t !== RARES[id].buyer);
    if (no.length) tried[id] = no;
  }
  return { known, tried };
}
