/**
 * Rare finds: curiosities that turn up now and then, each only in one kind of place. No trader asks for them by name.
 * One of the five at the hideout wants each, and pays its full price for it (more at their higher tiers) and the
 * reputation its rarity (RARITIES) earns. Which one is for the captain to find out: the description is the clue, and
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

/**
 * How rare a find is. When a place turns one up, its rarity is drawn first by weight, among the rarities that place
 * has, then one of them. rep: the reputation the trader who wants it gives for it. color: its label in the ledger.
 */
export const RARITIES = Object.freeze({
  common: Object.freeze({ name: 'Common', weight: 62, rep: 10, color: '#5a4a3a' }),
  rare: Object.freeze({ name: 'Rare', weight: 26, rep: 25, color: '#2f5d9a' }),
  epic: Object.freeze({ name: 'Epic', weight: 9, rep: 50, color: '#6a3a8a' }),
});

const rare = (name, buyer, from, rarity, price, size, weight, description) => Object.freeze({ name, buyer, from, rarity, price, size, weight, description });
/** Every rare find: who wants it (never shown until found out), where it is found, how rare, and what it says about itself. */
export const RARES = Object.freeze({
  // Mara Vane, the shipwright and gunsmith
  gun_mold: rare('Gun founder’s mold', 'mara', 'fort', 'rare', 180, [2, 1], 30, 'A clay-and-iron mold for casting a small gun, taken from a fort’s armory. Useless to anyone who doesn’t cast guns.'),
  fine_gunlock: rare('Fine gunlock', 'mara', 'warship', 'rare', 160, [1, 1], 4, 'A flintlock for firing a great gun, made by a master: the flint strikes true every time. Someone who fits out a ship’s guns would know its worth.'),
  half_model: rare('Builder’s half model', 'mara', 'town', 'rare', 180, [2, 1], 6, 'Half a hull carved in pear wood, in layers that come apart: a builder takes the lines of a ship from it.'),
  caulking_irons: rare('Caulker’s irons', 'mara', 'wreck', 'common', 90, [1, 1], 10, 'A roll of chisels for driving oakum into a ship’s seams, worn bright with use. For whoever keeps hulls tight.'),
  oak_knee: rare('Live oak knee', 'mara', 'village', 'common', 120, [2, 1], 28, 'A crook of live oak grown in just the right bend, cut by islanders who knew what it was for. It braces a deck beam to a ship’s side.'),
  foundry_drawings: rare('Foundry drawings', 'mara', 'castle', 'epic', 380, [1, 1], 2, 'Plans for a new long gun, rolled and sealed for the governor. A gunsmith would give a lot to read them.'),
  ship_bottle: rare('Ship in a bottle', 'mara', 'pirate', 'common', 110, [2, 1], 4, 'A tiny ship rigged inside a bottle, every spar true to life. Only someone who builds the real thing would value the work in it.'),
  ships_bell: rare('Ship’s bell', 'mara', 'wreck', 'rare', 200, [1, 1], 25, 'A bronze bell with a lost ship’s name cast round it. A builder hangs one in every new hull, and an old one brings luck.'),
  figurehead: rare('Carved figurehead', 'mara', 'market', 'epic', 380, [2, 2], 30, 'A lion carved and gilded for a ship’s bow, bought cheap from a beachcomber. Whoever builds ships would set it on a new one.'),
  lignum_blocks: rare('Lignum vitae blocks', 'mara', 'pirate', 'common', 100, [1, 1], 12, 'Pulley blocks with sheaves of lignum vitae, the hardest wood there is, that never wear. Wanted wherever ships are built and rigged.'),
  // Inez Salcedo, the quartermaster
  fever_bark: rare('Fever bark', 'inez', 'village', 'rare', 140, [1, 1], 5, 'Bitter bark from the hills, ground and taken against the shaking fever. Whoever stocks a ship’s stores would want it.'),
  saffron: rare('Saffron casket', 'inez', 'merchant', 'rare', 200, [1, 1], 2, 'A small locked casket of saffron threads, worth more than its weight in silver to someone who stocks a galley.'),
  purser_ledger: rare('Purser’s ledger', 'inez', 'warship', 'common', 110, [1, 1], 3, 'A navy purser’s accounts: every cask of beef, every bag of biscuit, and what it cost. Someone who keeps stores could use the prices.'),
  bone_saw: rare('Surgeon’s saw', 'inez', 'pirate', 'common', 100, [2, 1], 6, 'A fine steel saw from a surgeon’s case, with a bone handle. For whoever fills the medicine chests.'),
  vanilla: rare('Vanilla pods', 'inez', 'market', 'common', 130, [1, 1], 2, 'Black pods of vanilla, cured slowly in the sun and tied in a bundle. A cook’s treasure.'),
  dripstone: rare('Dripstone filter', 'inez', 'fort', 'common', 90, [1, 1], 20, 'A carved stone bowl that drips foul water through clean. A garrison drank from it; a ship’s stores could use it.'),
  cheese: rare('Wheel of cheese', 'inez', 'merchant', 'common', 70, [1, 1], 15, 'A whole wheel of hard cheese sealed in red wax: it keeps for months at sea, and a ship’s stores are glad of it.'),
  olive_jar: rare('Olive jar', 'inez', 'galleon', 'common', 80, [1, 1], 20, 'A Spanish clay jar of olive oil, its mouth sealed with pitch. Plain food, for whoever fills the stores.'),
  apothecary_jars: rare('Apothecary jars', 'inez', 'town', 'common', 120, [2, 1], 10, 'Painted jars of herbs, salves and powders from a town apothecary: what a ship’s medicine chest is filled from.'),
  // Elias Rook, the fleet broker
  ship_register: rare('Ship’s register', 'elias', 'merchant', 'common', 140, [1, 1], 2, 'A merchantman’s papers: her name, her owners, her port. With them a ship can be sold as if she had never been taken.'),
  letter_marque: rare('Letter of marque', 'elias', 'warship', 'rare', 240, [1, 1], 1, 'A commission, signed and sealed, letting a ship take prizes in the king’s name. Someone who deals in ships could make a captured one legal.'),
  porcelain: rare('Porcelain vase', 'elias', 'galleon', 'epic', 360, [1, 1], 4, 'Blue and white porcelain from the far side of the world, packed in straw. Fine wares, for buyers with money.'),
  rutter: rare('Pilot’s rutter', 'elias', 'castle', 'epic', 420, [1, 1], 2, 'A secret book of sailing directions: the soundings, marks and currents of the galleon route. Whoever deals in ships and voyages would pay well.'),
  ambergris: rare('Ambergris', 'elias', 'wreck', 'epic', 380, [1, 1], 4, 'A waxy gray lump washed up in a wreck, smelling of the sea. Perfumers abroad pay a fortune; a dealer in fine wares knows them.'),
  backstaff: rare('Backstaff', 'elias', 'town', 'rare', 190, [2, 1], 4, 'A navigator’s backstaff of boxwood and brass, for taking the sun’s height with your back to it. A fine instrument for whoever fits out a ship to sell.'),
  jade_chess: rare('Jade chess set', 'elias', 'galleon', 'epic', 400, [2, 1], 8, 'A chess set carved in green and white jade, in a lacquered box. A rich man’s toy, for a buyer with rich clients.'),
  silk_carpet: rare('Silk carpet', 'elias', 'merchant', 'epic', 380, [3, 1], 14, 'A carpet of knotted silk from Persia, rolled tight in canvas. Fine wares, for a dealer whose buyers have palaces.'),
  musical_clock: rare('Musical clock', 'elias', 'town', 'epic', 400, [1, 1], 10, 'A gilt clock that plays a tune on the hour, from a rich merchant’s parlor. Someone with rich clients would find it a buyer.'),
  // Nessa Bell, the crew recruiter
  officer_sword: rare('Officer’s sword', 'nessa', 'warship', 'rare', 170, [3, 1], 5, 'A navy officer’s sword with a gilt hilt. Fighting men follow whoever carries one; someone who hires them would know.'),
  bosun_call: rare('Silver bosun’s call', 'nessa', 'merchant', 'common', 110, [1, 1], 1, 'The bosun’s silver whistle, on its chain: every order on deck is piped with it. For someone who finds hands for ships.'),
  ship_articles: rare('Ship’s articles', 'nessa', 'pirate', 'common', 120, [1, 1], 1, 'A pirate crew’s articles, signed and marked by every man: their shares, their rules, their names. Whoever signs on men would want to see them.'),
  tattoo_needles: rare('Tattooer’s needles', 'nessa', 'village', 'common', 80, [1, 1], 1, 'Bone needles and a pot of soot ink, wrapped in cloth. Sailors line up for them.'),
  bone_dice: rare('Bone dice and cup', 'nessa', 'market', 'common', 70, [1, 1], 1, 'A leather cup and a pair of loaded bone dice. A crew between voyages would play for anything.'),
  recruiting_drum: rare('Recruiting drum', 'nessa', 'fort', 'common', 100, [2, 2], 12, 'A garrison’s painted drum, beaten in the square to call young men to sign. Someone who signs on crews could use it.'),
  red_coat: rare('Captain’s red coat', 'nessa', 'pirate', 'epic', 340, [2, 1], 6, 'A pirate captain’s coat of red velvet laced with gold. Men follow a coat like that, and whoever signs them on knows it.'),
  garrison_colors: rare('Garrison colors', 'nessa', 'fort', 'epic', 340, [2, 1], 4, 'A fort’s flag, hauled down at the last and carried off. Fighting men would sign on under it.'),
  breastplate: rare('Steel breastplate', 'nessa', 'castle', 'rare', 220, [1, 1], 25, 'A castle guard’s breastplate of polished steel. Boarders would fight over it; someone who hires boarders would know.'),
  // Old Tom, the fence
  crucifix: rare('Jeweled crucifix', 'tom', 'castle', 'epic', 420, [1, 1], 3, 'Gold, set with rubies, from a castle chapel. No honest buyer would touch it; a fence asks no questions.'),
  black_pearl: rare('Black pearl', 'tom', 'market', 'rare', 260, [1, 1], 1, 'A single black pearl as big as a pea, bought from a diver for less than it is worth. The kind of thing that is sold quietly.'),
  narwhal_tusk: rare('Narwhal tusk', 'tom', 'wreck', 'epic', 420, [3, 1], 10, 'A long spiral of ivory, sold in far ports as a unicorn’s horn. Odd enough that only a dealer in odd things will take it.'),
  snuffbox: rare('Gold snuffbox', 'tom', 'town', 'rare', 220, [1, 1], 1, 'A merchant’s gold snuffbox with his initials on the lid. Engraved, it can only be sold quietly.'),
  governor_seal: rare('Governor’s seal', 'tom', 'galleon', 'rare', 260, [1, 1], 2, 'The silver seal of a colony’s governor, for stamping his orders. Somebody who forges papers would pay for it.'),
  signet_ring: rare('Signet ring', 'tom', 'pirate', 'rare', 180, [1, 1], 1, 'A gold ring with a family’s crest, cut for sealing letters. Taken from someone who did not give it up; sold where no one asks.'),
  signal_book: rare('Navy signal book', 'tom', 'warship', 'epic', 360, [1, 1], 4, 'The navy’s secret book of flag signals, bound in lead to be thrown overboard before capture. Sold quietly, it is worth a fortune to the wrong people.'),
  castle_keys: rare('Castle keys', 'tom', 'castle', 'common', 90, [1, 1], 6, 'A ring of the castle’s iron keys: to the strongroom, the armory and the cells. Only a thief has a use for them.'),
  feather_cloak: rare('Feather cloak', 'tom', 'village', 'epic', 360, [2, 1], 4, 'A chief’s cloak of red and green feathers, years in the making. No open market would take it; it can only be sold quietly.'),
});

/**
 * Set aside for now, and not in the game: the legendary finds, treasures of old stories, one for each kind of place
 * and two for each trader. They are to be one of a kind for each captain, which needs more thought (what happens to
 * one lost with a captain's ship, and to one in a hold every captain on a voyage shares). To bring them back, add
 * LEGENDARY to RARITIES and the finds to RARES; their models and icons are built already (tools/build_rares.py).
 */
export const LEGENDARY = Object.freeze({
  rarity: Object.freeze({ name: 'Legendary', weight: 3, rep: 150, color: '#b8741a' }),
  finds: Object.freeze({
    holy_grail: rare('The Holy Grail', 'tom', 'castle', 'legendary', 2500, [1, 1], 3, 'A plain cup of olive wood, worn smooth, kept in a castle chapel’s locked chest: the cup of the Last Supper, so the chaplain’s note says. No church would buy it from a pirate; a fence has buyers who ask no questions.'),
    golden_fleece: rare('The Golden Fleece', 'elias', 'galleon', 'legendary', 2400, [2, 2], 12, 'The fleece of the golden ram, its wool shining like beaten gold, sought by the first ship’s crew in the oldest story of the sea. Only a dealer with the richest buyers in the world could find a price for it.'),
    trident: rare('Poseidon’s trident', 'mara', 'wreck', 'legendary', 2000, [3, 1], 25, 'A three-pronged spear of green bronze brought up from the deep, said to be the sea god’s own: storms fall quiet before it. Whoever forges metal and builds ships would give anything to learn how it was made.'),
    philosophers_stone: rare('The Philosopher’s Stone', 'inez', 'town', 'legendary', 2200, [1, 1], 5, 'A dull red stone in an alchemist’s box, said to turn lead into gold and to brew the elixir of life. Whoever keeps a crew’s medicine chests would try the elixir first.'),
    eldorado_crown: rare('Crown of El Dorado', 'tom', 'village', 'legendary', 2400, [1, 1], 8, 'The crown of the Gilded Man, the king who bathed in gold dust in a lake in the mountains: El Dorado was real. Too famous to sell in the open; only a fence could move it.'),
    youth_water: rare('Water of the Fountain of Youth', 'inez', 'market', 'legendary', 1800, [1, 1], 3, 'A stoppered flask from the spring the old explorers looked for: a drop heals any wound, they say. Whoever doctors a crew and stocks its stores would know what to do with it.'),
    kraken_beak: rare('The Kraken’s beak', 'nessa', 'pirate', 'legendary', 1500, [2, 2], 30, 'The beak of the Kraken itself, as big as a rowboat’s bow, cut from the monster that took whole ships. Sailors would sign on with any captain who owned it.'),
    dutchman_log: rare('The Flying Dutchman’s log', 'nessa', 'warship', 'legendary', 1600, [1, 1], 3, 'The log of the ghost ship doomed to sail forever, its last page written in a hand that shakes. Every sailor knows the story; a crew would follow whoever had read it.'),
    prester_john: rare('Letter of Prester John', 'elias', 'merchant', 'legendary', 1500, [1, 1], 1, 'A letter from the priest-king of a fabled kingdom in the East, offering trade in gold, gems and spices without end. A broker who dealt with him would be the richest in the world.'),
    atlantis_tablet: rare('Orichalcum tablet', 'mara', 'fort', 'legendary', 1900, [1, 1], 20, 'A tablet of orichalcum, the red-gold metal of drowned Atlantis, harder than any steel and never tarnished. A smith would give anything for its secret.'),
  }),
});

/** The rare finds as items (src/sim/inventory.js): trade goods of a kind, kind 'loot', marked rare. */
export const RARE_ITEMS = Object.freeze(Object.fromEntries(Object.entries(RARES).map(([id, r]) =>
  [id, Object.freeze({ name: r.name, kind: 'loot', rare: true, rarity: r.rarity, size: r.size, weight: r.weight, price: r.price, icon: id, description: r.description })])));

export const isRare = (id) => typeof id === 'string' && Object.hasOwn(RARES, id);
/** What is found at a place. */
export const raresAt = (place) => Object.keys(RARES).filter((id) => RARES[id].from === place);

/** One of a place's finds, its rarity drawn by weight among those the place has (roll: 0..1, called twice). */
export function rarePick(place, roll = Math.random) {
  const at = raresAt(place);
  if (!at.length) return null;
  const tiers = Object.keys(RARITIES).filter((k) => at.some((id) => RARES[id].rarity === k));
  let w = roll() * tiers.reduce((n, k) => n + RARITIES[k].weight, 0), tier = tiers[tiers.length - 1];
  for (const k of tiers) { if (w < RARITIES[k].weight) { tier = k; break; } w -= RARITIES[k].weight; }
  const of = at.filter((id) => RARES[id].rarity === tier);
  return of[Math.min(of.length - 1, Math.floor(roll() * of.length))];
}

/** A rare find at a place, or null: rolled once against the place's chance, then picked by rarity. */
export function rareFind(place, roll = Math.random) {
  if (!Object.hasOwn(RARE_PLACES, place) || !(roll() < RARE_PLACES[place].chance)) return null;
  return rarePick(place, roll);
}
/** The reputation the trader who wants a rare find gives for one. */
export const rareRep = (id) => (isRare(id) ? RARITIES[RARES[id].rarity].rep : 0);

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
