/**
 * Ship classes, gun batteries and upgrades, and the stats a loadout gives.
 *
 * A loadout is { cls, battery, upgrades: [ids] }: small, so it is easy to save
 * and to send over the network. computeStats() turns it into the numbers the
 * game uses. Everything is a multiplier on the frigate (1 = as the frigate),
 * except where a field says otherwise.
 *
 * Three budgets keep upgrades as trade-offs, not straight power:
 *   - tonnage: guns and many upgrades weigh something; the more of her
 *     tonnage is used, the slower she sails and turns, and the lower she sits
 *   - slots: each class has so many upgrade slots of each kind
 *   - crew: specialists take crew slots, and every hand lost costs upkeep
 */

/**
 * The seas the raid maps can be set in. Each class lists the waters she belongs
 * in, so a map can fill itself with ships that fit it (see classesIn()).
 */
export const WATERS = {
  caribbean: 'The Caribbean and the Spanish Main',
  atlantic: 'The Atlantic coasts of Europe and America',
  mediterranean: 'The Mediterranean and the Barbary Coast',
  indian: 'The Indian Ocean: the Red Sea, Arabia, India and Madagascar',
  southchina: 'The South China Sea and the Indies',
};

/**
 * The ship classes. value is what she costs to buy (her hull and rig; guns and
 * upgrades are priced on top). traits are built into the class and work like
 * upgrades that take no slot. oars: the share of her speed her sweeps or
 * paddles give her whatever the wind, even dead into it.
 */
// holds: the plan of her hold, drawn by hand for each size it can be (as built, and with the extra hold fitted): rows
// from the bow aft, '#' a cell. The number of cells is the hold's size (tests/inventory.test.js checks each against
// computeStats). See holdPlan in src/sim/inventory.js; a size with no drawing is a plain grid.
export const CLASSES = {
  starter: {
    name: 'Beginner boat', art: 'sloop', rig: 'foreaft',
    blurb: 'Always available. A fragile boat with a small hold; fitted gear and cargo remain at risk.',
    hull: 30, crew: 12, speed: 0.9, turn: 1.5, inertia: 0.45, reload: 2.4,
    cargoSlots: 12, hold: 10, tonnage: 6, value: 0,
    battery: 'light', slots: { hull: 1, rig: 1, guns: 1, crew: 1, hold: 1 },
    holds: { 12: ['.##.', '####', '####', '.##.'], 18: ['.##.', '####', '####', '####', '.##.', '.##.'] },
  },
  piragua: {
    name: 'War canoe', art: 'piragua', rig: 'foreaft', origin: 'Carib and Miskito, taken up by the buccaneers',
    waters: ['caribbean'],
    blurb: 'The boarder. A long dugout crammed with paddlers and muskets, swivels on her gunwales: she paddles straight into the wind, turns on the spot and can board a ship at half hull or below if she gets alongside. Her men fight like devils, but a few good hits sink her and she holds almost nothing.',
    hull: 35, crew: 26, speed: 0.95, turn: 1.9, inertia: 0.3, reload: 2.0,
    cargoSlots: 12, hold: 4, tonnage: 6, value: 600, oars: 0.5,
    traits: { marines: 1, swivels: 1, boarder: 1 },
    battery: 'light', slots: { hull: 0, rig: 1, guns: 1, crew: 2, hold: 0 },
    holds: { 12: ['##', '##', '##', '##', '##', '##'] },
  },
  sloop: {
    name: 'Sloop', art: 'sloop', rig: 'foreaft', origin: 'English, built in Jamaica and Bermuda',
    waters: ['caribbean', 'atlantic'],
    blurb: 'Scout and runner. Points far closer to the wind than any square-rigger and turns on a coin, but a few broadsides finish her.',
    hull: 45, crew: 20, speed: 1.0, turn: 1.5, inertia: 0.45, reload: 2.4,
    cargoSlots: 18, hold: 10, tonnage: 10, value: 1500,
    battery: 'light', slots: { hull: 1, rig: 1, guns: 1, crew: 1, hold: 1 },
    holds: { 18: ['.##.', '####', '####', '####', '####'], 27: ['.###.', '#####', '#####', '#####', '#####', '.###.', '..#..'] },
  },
  schooner: {
    name: 'Schooner', art: 'schooner', rig: 'foreaft', origin: 'English colonial, from the Chesapeake',
    waters: ['caribbean', 'atlantic'],
    blurb: 'The raider. Long, low and narrow under two raked masts: the fastest ship there is on a reach and close to the wind, and she turns well, but her light hull will not stand a slugging match.',
    hull: 55, crew: 28, speed: 1.1, turn: 1.35, inertia: 0.55, reload: 2.6,
    cargoSlots: 12, hold: 14, tonnage: 13, value: 2500,
    battery: 'light', slots: { hull: 1, rig: 2, guns: 1, crew: 1, hold: 1 },
    holds: { 12: ['.#.', '.#.', '###', '###', '###', '.#.'], 18: ['.#.', '.#.', '###', '###', '###', '###', '###', '.#.'] },
  },
  xebec: {
    name: 'Xebec', art: 'xebec', rig: 'foreaft', origin: 'Barbary corsairs of Algiers, Tunis and Salé',
    waters: ['mediterranean'],
    blurb: 'The corsair. Three lateen sails over a long, narrow hull, and sweeps to row her when the wind fails or heads her. Quick, handy and packed with fighting men, with swivels on her rails; her hull is thin.',
    hull: 55, crew: 55, speed: 1.05, turn: 1.45, inertia: 0.5, reload: 2.5,
    cargoSlots: 12, hold: 12, tonnage: 15, value: 3200, oars: 0.35,
    traits: { swivels: 1 },
    battery: 'light', slots: { hull: 1, rig: 1, guns: 2, crew: 2, hold: 1 },
    holds: { 12: ['.##.', '.##.', '####', '####'], 18: ['.##.', '.##.', '####', '####', '####', '.##.'] },
  },
  dhow: {
    name: 'Dhow', art: 'dhow', rig: 'foreaft', origin: 'Arab and Indian, from Muscat to Surat',
    waters: ['indian'],
    blurb: 'The trader of the monsoon. Two great lateen sails raked forward over a high carved stern: she points well, handles lightly and carries a good cargo, but she has only a pair of guns a side.',
    hull: 60, crew: 26, speed: 0.98, turn: 1.1, inertia: 0.7, reload: 3.0,
    cargoSlots: 35, hold: 45, tonnage: 12, value: 2400,
    battery: 'light', slots: { hull: 1, rig: 1, guns: 1, crew: 1, hold: 2 },
    holds: { 35: ['..###..', '.#####.', '#######', '#######', '.#####.', '.#####.', '..###..'], 53: ['..###..', '.#####.', '#######', '#######', '#######', '#######', '#######', '.#####.', '.#####.'] },
  },
  brigantine: {
    name: 'Brigantine', art: 'brigantine', rig: 'mixed', origin: 'French and English privateers',
    waters: ['caribbean', 'atlantic', 'mediterranean'],
    blurb: 'The privateer. Square sails on the fore for running, a big fore-and-aft mainsail for working to windward: between a sloop and a brig in everything, and good at both points of sailing.',
    hull: 60, crew: 32, speed: 1.03, turn: 1.3, inertia: 0.6, reload: 2.6,
    cargoSlots: 14, hold: 18, tonnage: 15, value: 2800,
    battery: 'light', slots: { hull: 1, rig: 2, guns: 1, crew: 1, hold: 1 },
    holds: { 14: ['..#..', '.###.', '#####', '#####'], 21: ['.###.', '.###.', '#####', '#####', '#####'] },
  },
  brig: {
    name: 'Brig', art: 'brig', rig: 'square', origin: 'English and French',
    waters: ['caribbean', 'atlantic', 'mediterranean'],
    blurb: 'The all-rounder. Two masts, four guns a side, room for a few upgrades in every department.',
    hull: 70, crew: 35, speed: 1.0, turn: 1.2, inertia: 0.7, reload: 2.8,
    cargoSlots: 36, hold: 25, tonnage: 18, value: 3500,
    battery: 'medium', slots: { hull: 2, rig: 1, guns: 1, crew: 2, hold: 1 },
    holds: { 36: ['.####.', '######', '######', '######', '######', '######', '..##..'], 54: ['.####.', '######', '######', '######', '######', '######', '######', '######', '######', '..##..'] },
  },
  fluyt: {
    name: 'Fluyt', art: 'fluyt', rig: 'square', origin: 'Dutch, the carrier of the world’s trade',
    waters: ['atlantic', 'caribbean', 'indian', 'southchina'],
    blurb: 'The hauler. A broad Dutch hull that leans in to a narrow deck, with more than twice a frigate’s hold: slow and lightly gunned, but she brings the most home.',
    hull: 85, crew: 30, speed: 0.82, turn: 0.85, inertia: 1.15, reload: 3.4,
    cargoSlots: 60, hold: 80, tonnage: 20, value: 4500,
    battery: 'light', slots: { hull: 2, rig: 1, guns: 1, crew: 1, hold: 3 },
    holds: { 60: ['..####..', '.######.', '########', '########', '########', '########', '########', '.######.', '..####..'], 90: ['..####..', '.######.', '########', '########', '########', '########', '########', '########', '########', '########', '.######.', '.######.', '..####..'] },
  },
  junk: {
    name: 'Junk', art: 'junk', rig: 'foreaft', origin: 'Chinese, from Fujian and Canton',
    waters: ['southchina', 'indian'],
    blurb: 'The fortress of the China seas. Battened sails that point well and hold together when shot through, and a hull divided by bulkheads that reduce hull damage. Stout and roomy, but no flyer.',
    hull: 90, crew: 45, speed: 0.9, turn: 1.0, inertia: 0.9, reload: 3.0,
    cargoSlots: 38, hold: 50, tonnage: 20, value: 5500,
    traits: { armor: 0.9, rigDamage: 0.75 },
    battery: 'medium', slots: { hull: 2, rig: 1, guns: 1, crew: 2, hold: 2 },
    holds: { 38: ['#####', '#####', '#####', '#####', '#####', '#####', '#####', '.###.'], 57: ['..###..', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '.#####.'] },
  },
  frigate: {
    name: 'Frigate', art: 'frigate', rig: 'square', origin: 'English, French and Dutch navies',
    waters: ['caribbean', 'atlantic', 'mediterranean', 'indian'],
    blurb: 'The hunter. Fastest of all before the wind, five guns a side and the crew to work them, but she is costly to lose.',
    hull: 100, crew: 60, speed: 1.0, turn: 1.0, inertia: 1.0, reload: 3,
    cargoSlots: 54, hold: 30, tonnage: 26, value: 8000,
    battery: 'medium', slots: { hull: 2, rig: 2, guns: 2, crew: 2, hold: 1 },
    holds: { 54: ['..##..', '.####.', '######', '######', '######', '######', '######', '######', '######', '######'], 81: ['...#...', '.#####.', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '.#####.'] },
  },
  galleon: {
    name: 'Galleon', art: 'galleon', rig: 'square', origin: 'Spanish, of the treasure fleets and the Manila run',
    waters: ['caribbean', 'atlantic', 'southchina'],
    blurb: 'The treasure ship. Towering castles, three tiers of heavy guns and the stoutest hull afloat; she wins any slugging match she can bring to bear, but she wallows, turns like a church and is a fortune to lose.',
    hull: 150, crew: 90, speed: 0.74, turn: 0.65, inertia: 1.5, reload: 3.4,
    cargoSlots: 53, hold: 70, tonnage: 36, value: 14000,
    battery: 'heavy', slots: { hull: 3, rig: 1, guns: 2, crew: 2, hold: 2 },
    holds: { 53: ['...#...', '.#####.', '#######', '#######', '#######', '#######', '#######', '#######', '.#####.'], 80: ['...#...', '.#####.', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '#######', '.#####.', '..###..', '..###..'] },
  },
  trader: {
    name: 'Trader', art: 'trader', rig: 'square', npc: true, origin: 'Any merchant house',
    waters: ['caribbean', 'atlantic', 'mediterranean', 'indian', 'southchina'],
    blurb: 'A merchantman: a deep hold, thin planking and a small crew; slow, lightly armed, and quick to strike her colors.',
    hull: 55, crew: 20, speed: 0.66, turn: 0.8, inertia: 1.2, reload: 4.5,
    cargoSlots: 60, hold: 120, tonnage: 14, value: 5000,
    battery: 'light', slots: { hull: 1, rig: 1, guns: 1, crew: 1, hold: 3 },
  },
};
// the order the shipyard lists them in: small to large
export const PLAYABLE = ['starter', 'piragua', 'sloop', 'schooner', 'xebec', 'dhow', 'brigantine', 'brig', 'fluyt', 'junk', 'frigate', 'galleon'];
/** The classes a captain may own and sail: the playable ones, and a merchantman she took as a prize and brought home. */
export const OWNABLE = [...PLAYABLE, 'trader'];

/** The classes that belong in a sea (a WATERS key), playable ones only unless npc is set. */
export function classesIn(water, npc = false) {
  return Object.keys(CLASSES).filter((k) => CLASSES[k].waters?.includes(water) && (npc || !CLASSES[k].npc));
}

/**
 * The guns themselves. weight is per gun (one each side). power scales what a
 * hit does; falloff how fast it loses punch with range; speed the ball's flight.
 * BATTERY (below) also answers for modified guns: 'long+bored' is long guns bored out.
 */
const BASE_BATTERY = {
  falconet: { ammoTypes: ['round', 'chain', 'grape'], name: 'Falconets', weight: 0.9, power: 0.4, reload: 0.52, speed: 1.05, spread: 1.35, falloff: 1.5, range: 0.7, volleyGap: 0.025, volleyJitter: 0.015, flash: 0.5, smoke: 0.45, recoil: 0.35, value: 160,
    desc: 'Skirmisher battery. Very rapid reload and light fittings, but weak individual hits, short reach and loose grouping. Uses round, chain and grape.' },
  culverin: { ammoTypes: ['round', 'chain'], name: 'Culverins', weight: 2.3, power: 1.05, reload: 1.2, speed: 1.08, spread: 0.72, falloff: 0.8, range: 1.18, volleyGap: 0.095, volleyJitter: 0.02, flash: 1.05, smoke: 1.1, recoil: 1.15, value: 320,
    desc: 'Escort battery. Accurate mid-to-long range fire and modest extra punch, traded for weight and 20% slower reload. Uses round and chain only.' },
  light: { ammoTypes: ['round', 'chain', 'grape'], name: 'Light guns', weight: 1.2, power: 0.65, reload: 0.72, speed: 1.05, spread: 1.1, falloff: 1.2, range: 0.85, volleyGap: 0.045, volleyJitter: 0.025, flash: 0.7, smoke: 0.65, recoil: 0.55, value: 100,
    desc: 'Rapid rolling fire. Fast reload and low weight, but short reach and weak hull damage. Good for keeping pressure on while maneuvering.' },
  medium: { ammoTypes: ['round', 'chain', 'grape'], name: 'Medium guns', weight: 2.0, power: 1.0, reload: 1.0, speed: 1.0, spread: 1.0, falloff: 1.0, range: 1.0, volleyGap: 0.075, volleyJitter: 0.035, flash: 1, smoke: 1, recoil: 1, value: 200,
    desc: 'Balanced rolling broadside. Reliable reach, damage and reload without a specialized weakness.' },
  heavy: { ammoTypes: ['round', 'chain'], name: 'Heavy guns', weight: 3.0, power: 1.5, reload: 1.65, speed: 0.95, spread: 1.15, falloff: 0.9, range: 1.1, volleyGap: 0.14, volleyJitter: 0.035, flash: 1.5, smoke: 1.5, recoil: 1.7, value: 350,
    desc: 'Slow, thunderous rolling fire. 50% more damage per hit, but 65% longer reload and heavy fittings. Commit to a firing pass, then protect the reloading side.' },
  carronade: { ammoTypes: ['round', 'grape'], name: 'Carronades', weight: 1.4, power: 1.65, reload: 1.3, speed: 0.9, spread: 1.8, falloff: 2.2, range: 0.55, volleyGap: 0, volleyJitter: 0.025, flash: 1.35, smoke: 1.7, recoil: 1.4, value: 250,
    desc: 'Near-simultaneous close-range burst. 65% more damage, wide scatter and only 55% standard reach. Ambush weapon; vulnerable to ships that keep their distance.' },
  long: { ammoTypes: ['round', 'chain'], name: 'Long guns', weight: 2.6, power: 0.85, reload: 1.4, speed: 1.15, spread: 0.5, falloff: 0.6, range: 1.45, volleyGap: 0.11, volleyJitter: 0.015, flash: 0.9, smoke: 0.8, recoil: 0.9, value: 300,
    desc: 'Deliberate precision fire. 45% more reach and half the scatter, but 15% less damage and 40% longer reload. Keep clear of close-range brawls.' },
};

/** Ammunition supported by the equipped broadside battery. Unknown IDs fail closed to round. */
export function allowedAmmo(batteryId) {
  return [...(BATTERY[batteryId]?.ammoTypes || ['round'])];
}

/**
 * Upgrades by slot. mods multiply the stat of the same name (add, for fields
 * listed in ADDITIVE). Hold upgrades take effect once there is loot to carry.
 */
const BASE_UPGRADES = {
  // hull
  ribs: { slot: 'hull', name: 'Reinforced ribs', weight: 4, value: 1000,
    desc: '+40% hull, no damage reduction. -4% speed, -6% turn rate and 10% slower acceleration. A large repairable health reserve against penetrating fire.', mods: { hull: 1.4, speed: 0.96, turn: 0.94, accelerationMod: 0.9 } },
  ironbands: { slot: 'hull', name: 'Iron hull bands', weight: 4, value: 1300,
    desc: '40% hull damage reduction before penetration, no added hull health. -5% speed, -8% turn rate and 12% slower acceleration. Strongest against low-penetration shot.', mods: { armor: 0.6, speed: 0.95, turn: 0.92, accelerationMod: 0.88 } },
  oak: { slot: 'hull', name: 'Doubled oak planking', weight: 5, value: 900,
    desc: 'Brawler armor: +30% hull, 25% hull damage reduction before ammo penetration. -6% speed, -12% turn rate, slower acceleration; heavy.', mods: { hull: 1.3, armor: 0.75, speed: 0.94, turn: 0.88, inertia: 1.15 } },
  copper: { slot: 'hull', name: 'Copper sheathing', weight: 1, value: 1200,
    desc: '+8% speed for pursuit and escape, but -4% turn rate. No armor benefit.', mods: { speed: 1.08, turn: 0.96 } },
  stern: { slot: 'hull', name: 'Reinforced stern', weight: 2, value: 600,
    desc: '+8% hull and halves extra raking harm from stern shots. -4% turn rate; favors retreating under fire.', mods: { rakeResist: 0.5, hull: 1.08, turn: 0.96 } },
  bulkheads: { slot: 'hull', name: 'Reinforced bulkheads', weight: 2, value: 700,
    desc: '+10% hull and 15% hull damage reduction before penetration. -2% speed and -3% turn rate. Buys time to escape or repair.', mods: { armor: 0.85, hull: 1.1, speed: 0.98, turn: 0.97 } },
  pumps: { slot: 'hull', name: 'Internal bracing', weight: 1, value: 500,
    desc: '+15% hull with -1% speed. Lightweight reinforcement; no damage reduction.', mods: { hull: 1.15, speed: 0.99 } },
  ram: { slot: 'hull', name: 'Iron ram', weight: 3, value: 900,
    desc: 'An iron-shod beak at her bow. Running into a ship bow first does her twice the harm, and her own bow takes a third of it. -3% speed and -3% turn rate.', mods: { ram: 1, speed: 0.97, turn: 0.97 } },
  magazine: { slot: 'hull', name: 'Lined magazine', weight: 1, value: 500,
    desc: 'Fires start half as often and spread 40% slower. -2% turn rate. Fire protection, not general armor.', mods: { fireStart: 0.5, fireRate: 0.6, turn: 0.98 } },
  // rig
  maneuvering: { slot: 'rig', name: 'Handy lateen sails', weight: 1, value: 650,
    desc: '+20% turn rate and +15% helm response, but -6% speed. Cross an enemy broadside and bring your loaded bank to bear sooner.', mods: { turn: 1.2, helmResponse: 1.15, speed: 0.94 } },
  sprinter: { slot: 'rig', name: 'Quick-setting sails', weight: 1, value: 750,
    desc: '+30% acceleration and 20% faster sail changes, but -5% turn rate and 10% more sail damage. Regain speed after stopping to loot.', mods: { accelerationMod: 1.3, sailTime: 0.8, turn: 0.95, rigDamage: 1.1 } },
  racing: { slot: 'rig', name: 'Racing canvas', weight: 1, value: 1000,
    desc: '+12% speed, but 15% slower acceleration, -6% turn rate and 20% more sail damage. Best for sustained pursuit with intact sails.', mods: { speed: 1.12, accelerationMod: 0.85, turn: 0.94, rigDamage: 1.2 } },
  canvas: { slot: 'rig', name: 'Heavy canvas', weight: 1, value: 500,
    desc: 'Sails take 30% less shot damage. -3% speed, 20% longer sail changes and 10% slower helm response.', mods: { rigDamage: 0.7, speed: 0.97, sailTime: 1.2, helmResponse: 0.9 } },
  studding: { slot: 'rig', name: 'Studding sails', weight: 1, value: 600,
    desc: '+16% downwind speed, but 25% longer sail changes, -6% turn rate and 10% more sail damage. Escape with the wind.', mods: { downwind: 1.16, sailTime: 1.25, turn: 0.94, rigDamage: 1.1 } },
  spars: { slot: 'rig', name: 'Spare spars', weight: 3, value: 700,
    desc: 'One provisioned spare can replace a fallen mast at sea. 8% longer sail changes and substantial weight. Provision at home.', mods: { jury: 1, sailTime: 1.08 } },
  slings: { slot: 'rig', name: 'Chain slings', weight: 1, value: 400,
    desc: '70% lower yard critical chance and 25% less mast damage. 5% slower sail and capstan handling.', mods: { yardCrit: 0.3, mastDamage: 0.75, handling: 0.95 } },
  tight: { slot: 'rig', name: 'Tight rigging', weight: 0, value: 800,
    desc: 'Sail about 5 degrees closer to the wind, +20% helm response and +6% turn rate. -6% downwind drive. Suits tacking and precise firing passes.', mods: { upwind: 0.09, helmResponse: 1.2, turn: 1.06, downwind: 0.94 } },
  // guns
  chasers: { slot: 'guns', name: 'Chase guns', weight: 3, value: 800,
    desc: 'A long gun in the bow and one in the stern (X): fight while you run. They fire whatever shot the broadside has loaded.', mods: { chasers: 1 } },
  swivels: { slot: 'guns', name: 'Swivel guns', weight: 1, value: 400,
    desc: 'Small guns on the rail that sweep an enemy’s deck when she comes close. They fire swivel shot, and nothing else, and help boarders only with swivel shot aboard.', mods: { swivels: 1 } },
  locks: { slot: 'guns', name: 'Gunlocks', weight: 0.5, value: 600,
    desc: 'Flintlocks for the guns: 15% faster and tighter broadsides.', mods: { reload: 0.85, spread: 0.7 } },
  furnace: { slot: 'guns', name: 'Shot furnace', weight: 2, value: 900,
    desc: 'Heats round shot red-hot: a hull hit with it is five times as likely to start a fire. Broadsides reload 8% slower, and her own fires start 30% more often.', mods: { heated: 1, reload: 1.08, fireStart: 1.3 } },
  grapnels: { slot: 'guns', name: 'Grapnels', weight: 1, value: 600,
    desc: 'Grappling irons on the rail (T): board a ship still at 65% hull rather than 50%, from farther off and at a greater difference of speed. -1% speed.', mods: { grapnels: 1, speed: 0.99 } },
  mortar: { slot: 'guns', name: 'Mortar', weight: 4, value: 1100,
    desc: 'Lobs a bomb high over low land at the pointer (hold Z, let go to fire), out to half again a broadside’s reach, but never nearer than about two-thirds of it. It bursts on a deck, ignoring armor, and may start a fire. Slow to load and wild; each bomb takes a mortar shell from the hold, which the quartermaster sells.', mods: { mortar: 1 } },
  hoist: { slot: 'guns', name: 'Powder hoist', weight: 1, value: 500,
    desc: 'Changing the shot no longer means drawing loaded guns: the new shot is sent up at once. Her own fires start 10% more often.', mods: { hoist: 1, fireStart: 1.1 } },
  // crew
  quarters: { slot: 'crew', name: 'Extra quarters', weight: 2, value: 400,
    desc: 'Room for a quarter more crew. Recrew at home to fill new berths.', mods: { crew: 1.25 } },
  gunners: { slot: 'crew', name: 'Master gunner', weight: 0, value: 700,
    desc: 'Reloads 18% faster.', mods: { reload: 0.82 } },
  carpenter: { slot: 'crew', name: 'Carpenter’s crew', weight: 0, value: 600,
    desc: 'Remounts damaged guns and restores fitted sail repairs 70% faster.', mods: { repair: 1.7 } },
  sailmaker: { slot: 'crew', name: 'Sailmaker', weight: 0, value: 600,
    desc: 'Patches shot-through canvas at sea, up to 70%.', mods: { sailmaker: 1 } },
  surgeon: { slot: 'crew', name: 'Surgeon', weight: 0, value: 700,
    desc: 'Two in five more of the hurt are only wounded, and the wounded go back to their guns one every 45 seconds at sea; without a surgeon they lie below till port. Does not replace dead crew.', mods: { surgeon: 0.4 } },
  marines: { slot: 'crew', name: 'Marines', weight: 1, value: 800,
    desc: 'Musket fire into an enemy’s crew at close range.', mods: { marines: 1 } },
  bosun: { slot: 'crew', name: 'Bosun', weight: 0, value: 500,
    desc: 'Sails set and come in a third faster; the capstan too.', mods: { handling: 1.35 } },
  // hold
  hold: { slot: 'hold', name: 'Extra hold', weight: 0, value: 400,
    desc: 'Half as much room again for cargo (once there is loot to carry).', mods: { hold: 1.5 } },
  strongbox: { slot: 'hold', name: 'Strongbox', weight: 0.5, value: 900,
    desc: 'Legacy fitting. Loot protection is not active in private raids.', mods: { secure: 2 } },
};
export const SLOTS = ['hull', 'rig', 'guns', 'crew', 'hold'];
export const SLOT_NAMES = { hull: 'Hull', rig: 'Rigging', guns: 'Deck guns', crew: 'Specialists', hold: 'Hold' };
const ADDITIVE = new Set(['upwind', 'jury', 'chasers', 'swivels', 'marines', 'boarder', 'sailmaker', 'surgeon', 'secure', 'heated', 'grapnels', 'mortar', 'hoist', 'ram', 'grapnelHull', 'sailmakerCap']);

// ---------------------------------------------------------------------------
// Parts: what a captain fits into her own guns and fittings (src/sim/parts.js)
// ---------------------------------------------------------------------------
/**
 * Every battery and fitting is in a condition, and the condition is how many parts it takes (its sockets): a worn piece
 * one, a sound one two, a pristine one three (GRADES). The traders sell sound pieces; what is found at sea comes in any
 * condition (src/sim/inventory.js lootGrades). Condition changes nothing else about a piece but what it is worth.
 *
 * A piece is named by its plain id, its condition after a '#' if it isn't sound, and its parts in alphabetical order,
 * each after a '+': 'long#3+bored+sights' is pristine long guns with full-charge ladles and sights, 'ribs+knees' sound
 * reinforced ribs with iron knees, 'ribs#1' worn ones. The name is all there is to it, so a piece goes wherever a plain
 * one does (the stash, the hold, her fittings, a wreck, the fleet) and comes out the same. BATTERY and UPGRADES answer
 * for any such name that is allowed, with the numbers its parts give it; only the plain ones are listed (Object.keys).
 * What a player sees it called is the plain name: its condition and parts are shown beside it.
 */
export const GRADES = { 1: { name: 'Worn', value: 0.7 }, 2: { name: 'Sound', value: 1 }, 3: { name: 'Pristine', value: 1.4 } };
/** A piece in no other condition is sound. */
export const SOUND = 2;
/** The most parts any piece takes: a pristine one's. */
export const MAX_MODS = 3;

/**
 * Mounts: what a part is made to go on. Every gun and fitting has a few (PIECE_MOUNTS), some its own and some it shares
 * with others of its kind (truck carriages: light, medium, heavy and long guns and culverins), and a part goes into any
 * piece with its mount. The names finish "That part needs …".
 */
export const MOUNTS = {
  // guns: what they stand on, and what they are cast in
  truck: 'truck carriages', slide: 'slide carriages', yoke: 'swivel yokes',
  iron: 'cast-iron guns', bronze: 'bronze guns', longbore: 'long barrels', great: 'a great bore',
  // hull
  timber: 'oak timbers', frame: 'inside framing', outer: 'outer planking', plating: 'armored sides', sheathing: 'copper sheathing',
  bow: 'a ram bow', powder: 'a powder room',
  // rig
  canvas: 'sails', running: 'running rigging', standing: 'standing rigging', spar: 'spars', spare: 'spare spars',
  // deck guns
  chaser: 'chase guns', swivel: 'swivel guns', gunnery: 'the gun deck', locks: 'gunlocks', furnace: 'a shot furnace',
  hoist: 'a powder hoist', boarding: 'boarders', grapnels: 'grapnels', mortar: 'a mortar',
  // specialists and the hold
  hands: 'hands aboard', gunners: 'a master gunner', carpenter: 'a carpenter', sailmaker: 'a sailmaker', surgeon: 'a surgeon',
  marines: 'marines', quarters: 'quarters', bosun: 'a bosun', stowage: 'the hold',
};
/** The mounts of each gun and fitting, by its plain id. */
export const PIECE_MOUNTS = {
  light: ['truck', 'iron'], medium: ['truck', 'iron'], heavy: ['truck', 'iron', 'great'], long: ['truck', 'iron', 'longbore'],
  carronade: ['slide', 'iron', 'great'], culverin: ['truck', 'bronze', 'longbore'], falconet: ['yoke', 'bronze'],
  ribs: ['timber', 'frame'], bulkheads: ['timber', 'frame'], pumps: ['timber', 'frame'], oak: ['timber', 'outer', 'plating'],
  stern: ['timber', 'plating'], ironbands: ['outer', 'plating'], copper: ['outer', 'sheathing'], ram: ['bow'], magazine: ['powder'],
  maneuvering: ['canvas', 'running', 'spar'], sprinter: ['canvas', 'running'], racing: ['canvas', 'running'], canvas: ['canvas', 'running'],
  studding: ['canvas', 'running', 'spar'], spars: ['standing', 'spar', 'spare'], slings: ['running', 'standing'], tight: ['running', 'standing'],
  chasers: ['chaser'], swivels: ['swivel', 'boarding'], locks: ['gunnery', 'locks'], furnace: ['gunnery', 'furnace'], hoist: ['gunnery', 'hoist'],
  grapnels: ['boarding', 'grapnels'], mortar: ['mortar'],
  quarters: ['hands', 'quarters'], gunners: ['hands', 'gunners'], carpenter: ['hands', 'carpenter'], sailmaker: ['hands', 'sailmaker'],
  surgeon: ['hands', 'surgeon'], marines: ['hands', 'marines', 'boarding'], bosun: ['hands', 'bosun'],
  hold: ['stowage'], strongbox: ['stowage'],
};
for (const [id, m] of Object.entries(PIECE_MOUNTS)) (BASE_BATTERY[id] || BASE_UPGRADES[id]).mounts = m;

/**
 * The parts, each a thing in the hold or the stash (a 'part_<key>' item, src/sim/inventory.js) that goes into a free
 * socket of a piece with one of its mounts (on), and comes out again whole. A gun part's stats multiply the battery's
 * own numbers. A fitting part's mods go with the fitting's own, as a fitting's do (multiplied, or added for what is
 * counted: ADDITIVE), and weight multiplies the fitting's weight. what: what it is; price: what it is worth, bought or
 * sold; sold: the trader and the tier they sell it at (none: found at sea only); mark: how it shows on the ship
 * (src/client/fitlook.js): on the guns brass, band, rope or pale; on a fitting brass, fleck or pale.
 * The keys are how a piece with parts is written ('long+bored'), so they stay as they are.
 */
const P = (on, name, what, fx, price, sold, mark, extra = {}) => ({ on: on.split(' '), name, what, ...fx, price, sold, mark, ...extra });
export const WORK = {
  // --- guns ---
  tackle: P('truck', 'Quick tackle', 'Better blocks and breeching to run the guns out.', { stats: { reload: 0.92, spread: 1.06 } }, 280, ['mara', 1], 'rope'),
  carriages: P('truck', 'Light carriages', 'Lighter gun carriages, their cheeks cut thin.', { stats: { weight: 0.8, spread: 1.06 } }, 220, ['mara', 1], 'pale'),
  trucks: P('truck', 'Iron-shod trucks', 'Carriage wheels shod in iron, that roll the guns out quicker.', { stats: { reload: 0.96, weight: 1.08 } }, 200, ['mara', 1], 'rope'),
  bored: P('iron', 'Full-charge ladles', 'Bigger powder ladles for a full charge.', { stats: { power: 1.1, reload: 1.09 } }, 300, ['mara', 2], 'band'),
  gauge: P('iron', 'Shot gauges', 'Iron rings each ball is passed through, so only true ones are loaded.', { stats: { spread: 0.9, reload: 1.04 } }, 240, ['mara', 2], 'brass'),
  polished: P('bronze', 'Polished bores', 'Bores scoured bright, so the ball leaves them faster.', { stats: { speed: 1.08, falloff: 0.9, reload: 1.04 } }, 320, ['mara', 2], 'brass'),
  chamber: P('bronze', 'Chambered breeches', 'A narrow powder chamber cast into each breech: the same charge burns harder.', { stats: { power: 1.08, spread: 1.06 } }, 340, null, 'band'),
  sights: P('longbore', 'Sights and quoins', 'Brass sights and finer quoins to lay the guns by.', { stats: { spread: 0.85, range: 1.05 } }, 260, ['mara', 1], 'brass'),
  rammers: P('longbore', 'Jointed rammers', 'Rammers that fold, to load a long barrel without running the gun right in.', { stats: { reload: 0.93, weight: 1.06 } }, 260, ['mara', 2], 'rope'),
  screws: P('slide', 'Elevating screws', 'A brass screw under each breech in place of the quoin.', { stats: { range: 1.12, reload: 1.05 } }, 280, ['mara', 2], 'brass'),
  rollers: P('slide', 'Slide rollers', 'Iron rollers under the slides, so the guns run in and out on their own.', { stats: { reload: 0.92, spread: 1.08 } }, 240, ['mara', 2], 'rope'),
  tillers: P('yoke', 'Long tillers', 'Longer tillers to lay the swiveled guns by.', { stats: { spread: 0.88, reload: 1.05 } }, 180, ['mara', 1], 'pale'),
  pivots: P('yoke', 'Bushed pivots', 'Pivots bushed in brass and greased, to swing and load quickly.', { stats: { reload: 0.93, spread: 1.05 } }, 160, ['mara', 1], 'brass'),
  yokes: P('yoke', 'Forged yokes', 'Yokes forged thin instead of cast.', { stats: { weight: 0.8, falloff: 1.08 } }, 140, ['mara', 1], 'pale'),
  breeching: P('great', 'Double breeching', 'A second breeching rope on each gun, to hold a heavier charge.', { stats: { power: 1.06, weight: 1.1 } }, 300, ['mara', 3], 'rope'),
  wads: P('great', 'Felt wads', 'Felt wads rammed hard on the ball, so it keeps its punch.', { stats: { falloff: 0.88, reload: 1.05 } }, 260, null, 'band'),
  // --- hull ---
  treenails: P('timber', 'Locust treenails', 'Pegs of hard locust wood in place of iron, that never rust loose.', { mods: { hull: 1.04, speed: 0.99 } }, 260, ['mara', 1], 'fleck'),
  knees: P('timber', 'Iron knees', 'Forged knees at every beam end.', { mods: { hull: 1.06 }, weight: 1.15 }, 340, ['mara', 2], 'brass'),
  seasoned: P('timber', 'Seasoned timber', 'Timber dried for years: lighter, and nearly as strong.', { mods: { hull: 0.98 }, weight: 0.8 }, 240, ['mara', 1], 'pale'),
  riders: P('frame', 'Riders and standards', 'Timbers bolted across the frames inside.', { mods: { hull: 1.06, turn: 0.98 } }, 320, ['mara', 2], 'brass'),
  shores: P('frame', 'Breast shores', 'Shores wedged from side to side, to take a blow.', { mods: { armor: 0.95, speed: 0.99 } }, 280, ['mara', 2], 'pale'),
  caulking: P('outer', 'Pitch and oakum', 'Every seam payed fresh, so she slips through the water.', { mods: { speed: 1.015 }, weight: 1.1 }, 220, ['mara', 1], 'fleck'),
  whitestuff: P('outer', 'White stuff', 'Tallow, sulfur and resin on her bottom against weed.', { mods: { speed: 1.01, turn: 1.01, fireStart: 1.05 } }, 200, ['tom', 1], 'pale'),
  backing: P('plating', 'Bolted backing', 'Timber backing bolted behind it, to stop what comes through.', { mods: { armor: 0.93 }, weight: 1.15 }, 360, ['mara', 2], 'brass'),
  sloped: P('plating', 'Sloped strakes', 'Its strakes laid at a slant, so shot glances off.', { mods: { rakeResist: 0.85, armor: 0.97, turn: 0.99 } }, 340, ['mara', 3], 'pale'),
  rolled: P('plating', 'Rolled plates', 'Iron rolled thinner and harder.', { mods: { armor: 1.05 }, weight: 0.75 }, 300, ['mara', 2], 'brass'),
  felt: P('sheathing', 'Felt underlay', 'Tarred felt under the copper, to keep it tight.', { mods: { speed: 1.02 }, weight: 1.1 }, 300, ['mara', 2], 'fleck'),
  thinsheet: P('sheathing', 'Thin sheets', 'Copper rolled thin.', { mods: { speed: 0.99 }, weight: 0.6 }, 220, ['mara', 1], 'pale'),
  burnished: P('sheathing', 'Burnished sheets', 'Copper burnished smooth and bright.', { mods: { speed: 1.02, turn: 0.99 } }, 420, null, 'brass'),
  beak: P('bow', 'Bronze beak', 'A cast bronze beak over the iron.', { mods: { ramHarm: 1.25 }, weight: 1.1 }, 420, null, 'brass'),
  spur: P('bow', 'Barbed spur', 'A spur below the water that tears as it goes in.', { mods: { ramHarm: 1.15, speed: 0.99 } }, 300, ['mara', 2], 'fleck'),
  bowknees: P('bow', 'Bow knees', 'Knees braced behind her stem, so her own bow takes less.', { mods: { ramSelf: 0.7 }, weight: 1.15 }, 280, ['mara', 2], 'pale'),
  cutwater: P('bow', 'Fine cutwater', 'A cutwater faired fine, that parts the sea.', { mods: { speed: 1.015, ramHarm: 0.9 } }, 260, ['mara', 1], 'pale'),
  copperlined: P('powder', 'Copper-lined boxes', 'Powder boxes lined in copper, that strike no spark.', { mods: { fireStart: 0.9 }, weight: 1.2 }, 300, ['mara', 2], 'brass'),
  screens: P('powder', 'Fearnought screens', 'Wetted wool screens at the magazine door.', { mods: { fireRate: 0.85 }, weight: 1.2 }, 260, ['mara', 1], 'pale'),
  blankets: P('powder', 'Wetted blankets', 'Blankets kept wet by the powder.', { mods: { fireStart: 0.9, reload: 1.02 } }, 200, ['mara', 1], 'fleck'),
  scuttles: P('powder', 'Passing scuttles', 'Hatches cut so cartridges pass straight up to the guns.', { mods: { reload: 0.97, fireStart: 1.08 } }, 280, ['inez', 2], 'brass'),
  // --- rig ---
  boltropes: P('canvas', 'Bolt-ropes', 'Stout rope sewn round each sail’s edge.', { mods: { rigDamage: 0.9, sailTime: 1.05 } }, 240, ['mara', 1], 'pale'),
  flax: P('canvas', 'Fine flax', 'Sails cut from fine flax.', { mods: { speed: 1.015, rigDamage: 1.08 } }, 320, ['mara', 2], 'pale'),
  reefs: P('canvas', 'Reef points', 'An extra row of reef points.', { mods: { sailTime: 0.9, speed: 0.99 } }, 200, ['mara', 1], 'fleck'),
  leeches: P('canvas', 'Doubled leeches', 'The sails’ edges doubled, where shot tears them.', { mods: { rigDamage: 0.92, speed: 0.995 } }, 220, ['tom', 1], 'fleck'),
  sheaves: P('running', 'Brass sheaves', 'Blocks with brass sheaves that run free.', { mods: { handling: 1.06, sailTime: 0.96 } }, 360, ['mara', 3], 'brass'),
  hemp: P('running', 'Tarred hemp', 'Rope tarred against rot and shot.', { mods: { rigDamage: 0.93, handling: 0.97 } }, 200, ['tom', 1], 'fleck'),
  preventers: P('standing', 'Preventer stays', 'A second stay to each mast, should the first be shot away.', { mods: { mastDamage: 0.85, sailTime: 1.04 } }, 260, ['tom', 2], 'pale'),
  rigscrews: P('standing', 'Rigging screws', 'Iron screws to set the shrouds up taut.', { mods: { upwind: 0.035, handling: 0.98 } }, 340, null, 'brass'),
  fishplates: P('standing', 'Iron fish-plates', 'Plates bolted over the yards where they break.', { mods: { yardCrit: 0.85, turn: 0.99 } }, 240, ['mara', 1], 'brass'),
  pinespars: P('spar', 'Pine spars', 'Spars of light pine instead of fir.', { mods: { mastDamage: 1.08 }, weight: 0.7 }, 220, ['tom', 1], 'pale'),
  topmast: P('spare', 'Spare topmast', 'Another spar, enough for a second mast.', { mods: { jury: 1 }, weight: 1.3 }, 400, ['tom', 3], 'pale'),
  woolding: P('spare', 'Fishes and woolding', 'Fishes cut ready and rope to woold them, to step a spare quicker.', { mods: { juryTime: 0.7 }, weight: 1.1 }, 260, ['tom', 2], 'fleck'),
  // --- deck guns ---
  travbeds: P('chaser', 'Traversing beds', 'Beds that turn, to train the chase guns wider.', { mods: { chaseArc: 1.4, chaseReload: 1.05 } }, 340, ['inez', 2], 'brass'),
  chasetackle: P('chaser', 'Chase tackle', 'Tackle of their own for the chase guns.', { mods: { chaseReload: 0.8 }, weight: 1.1 }, 280, ['inez', 1], 'fleck'),
  chaseports: P('chaser', 'Wide chase ports', 'The chase ports cut wider.', { mods: { chaseArc: 1.25, hull: 0.99 } }, 240, null, 'pale'),
  chaselockers: P('chaser', 'Shot lockers forward', 'Lockers of shot by the chase guns.', { mods: { chaseReload: 0.9, hold: 0.98 } }, 220, ['inez', 1], 'brass'),
  wide: P('swivel', 'Wide mouths', 'Swivels belled at the muzzle, to spread their shot.', { mods: { swivelHits: 1.25, swivelRange: 0.85 } }, 220, ['inez', 1], 'brass'),
  longswivels: P('swivel', 'Long swivel barrels', 'Longer barrels for the swivels.', { mods: { swivelRange: 1.3, swivelHits: 0.9 } }, 260, ['inez', 2], 'brass'),
  stocks: P('swivel', 'Pivot stocks', 'Stocks to swing and load the swivels by.', { mods: { swivelTime: 0.8 }, weight: 1.2 }, 200, ['inez', 1], 'pale'),
  cartridges: P('gunnery', 'Flannel cartridges', 'Powder made up in flannel bags, ready to load.', { mods: { reload: 0.96, fireStart: 1.06 } }, 260, ['inez', 2], 'fleck'),
  matchtubs: P('gunnery', 'Match tubs', 'Tubs of water to keep slow match in.', { mods: { fireStart: 0.92, reload: 1.02 } }, 180, ['inez', 1], 'fleck'),
  pans: P('locks', 'Brass pans', 'Priming pans of brass, that do not rust.', { mods: { reload: 0.97 }, weight: 1.2 }, 280, ['inez', 2], 'brass'),
  flints: P('locks', 'Spare flints', 'Knapped flints, and a hand to change them.', { mods: { spread: 0.95, reload: 1.01 } }, 200, ['inez', 1], 'fleck'),
  quills: P('locks', 'Goose-quill tubes', 'Priming tubes of quill, quicker than loose powder.', { mods: { reload: 0.96, fireStart: 1.05 } }, 260, null, 'pale'),
  grate: P('furnace', 'Larger grate', 'A bigger grate, that heats the shot hotter.', { mods: { heatFire: 1.25, fireStart: 1.08 } }, 300, ['inez', 2], 'fleck'),
  firebrick: P('furnace', 'Firebrick lining', 'The furnace lined in firebrick.', { mods: { fireStart: 0.85 }, weight: 1.2 }, 280, ['inez', 1], 'pale'),
  bellows: P('furnace', 'Bellows', 'Bellows for the furnace, to heat the shot quicker.', { mods: { reload: 0.96, handling: 0.98 } }, 240, ['inez', 2], 'brass'),
  doublewhip: P('hoist', 'Double whip', 'The hoist rove as a double whip.', { mods: { reload: 0.97, fireStart: 1.03 } }, 220, ['inez', 1], 'fleck'),
  hoses: P('hoist', 'Leather hoses', 'Leather hoses the cartridges are passed up in.', { mods: { fireStart: 0.9 }, weight: 1.2 }, 240, ['inez', 2], 'pale'),
  axes: P('boarding', 'Boarding axes', 'Axes to cut through nettings and lines.', { mods: { boardPower: 1.12 }, weight: 1.2 }, 260, ['nessa', 1], 'brass'),
  grenadoes: P('boarding', 'Grenadoes', 'Iron grenades, thrown down on her deck.', { mods: { boardPower: 1.1, fireStart: 1.05 } }, 280, ['inez', 2], 'fleck'),
  nettings: P('boarding', 'Boarding nettings', 'Nets rigged above the rail, that boarders must cut through.', { mods: { boardPower: 1.08, speed: 0.995 } }, 220, ['nessa', 2], 'pale'),
  chainlines: P('grapnels', 'Chain lines', 'Chain in place of rope, that cannot be cut.', { mods: { grapnelHull: 5 }, weight: 1.3 }, 300, ['inez', 2], 'brass'),
  throwlines: P('grapnels', 'Long throw-lines', 'Longer lines, to throw farther.', { mods: { grapnelReach: 1.4, grapnelSpeed: 0.9 } }, 240, ['inez', 1], 'pale'),
  flukes: P('grapnels', 'Barbed flukes', 'Barbs on each fluke, that hold when she pulls away.', { mods: { grapnelSpeed: 1.25, grapnelReach: 0.9 } }, 260, null, 'brass'),
  bed: P('mortar', 'Iron bed', 'An iron bed for the mortar, that does not give.', { mods: { mortarScatter: 0.8 }, weight: 1.1 }, 340, ['inez', 2], 'brass'),
  plummet: P('mortar', 'Mortar arc', 'A brass arc and plummet to lay the mortar by.', { mods: { mortarScatter: 0.88, mortarReload: 1.05 } }, 260, ['inez', 1], 'brass'),
  carcass: P('mortar', 'Carcass fuses', 'Fuses that set the bomb burning where it falls.', { mods: { bombFire: 1.4, bombHull: 0.9 } }, 300, ['inez', 3], 'fleck'),
  heavycharge: P('mortar', 'Heavy charge', 'A bigger bursting charge in each shell.', { mods: { bombHull: 1.2, mortarReload: 1.1 } }, 320, null, 'fleck'),
  crane: P('mortar', 'Shell crane', 'A small crane to swing the shells up.', { mods: { mortarReload: 0.85 }, weight: 1.1 }, 280, ['inez', 2], 'pale'),
  // --- specialists ---
  rum: P('hands', 'Double rum ration', 'A second tot a day for every hand.', { mods: { handling: 1.03, reload: 0.98 } }, 260, ['nessa', 2], 'fleck'),
  articles: P('hands', 'Fair articles', 'Shares written fair, so hands sign on and stay.', { mods: { crew: 1.04, handling: 0.98 } }, 300, ['nessa', 3], 'pale'),
  quadrant: P('gunners', 'Gunner’s quadrant', 'A brass quadrant to lay each gun by.', { mods: { spread: 0.94, reload: 1.02 } }, 280, ['nessa', 1], 'brass'),
  measures: P('gunners', 'Powder measures', 'Copper measures, for a charge the same every time.', { mods: { reload: 0.95, power: 0.98 } }, 240, ['nessa', 1], 'brass'),
  drillbook: P('gunners', 'Gun-drill book', 'The great-gun exercise, written out and drilled.', { mods: { reload: 0.96, handling: 0.98 } }, 220, ['nessa', 2], 'pale'),
  linstocks: P('gunners', 'Spare linstocks', 'A linstock lit at every gun.', { mods: { reload: 0.97, fireStart: 1.05 } }, 180, null, 'fleck'),
  toolchest: P('carpenter', 'Carpenter’s chest', 'Augers, adzes and caulking irons.', { mods: { repair: 1.15 } }, 300, ['nessa', 1], 'brass'),
  plugs: P('carpenter', 'Shot plugs', 'Tapered plugs, cut ready to drive into shot holes.', { mods: { hull: 1.03 } }, 240, ['nessa', 1], 'pale'),
  sparetimber: P('carpenter', 'Spare timber', 'Planks and scantling stowed on deck.', { mods: { repair: 1.2, speed: 0.99 } }, 260, ['nessa', 2], 'pale'),
  palm: P('sailmaker', 'Palm and needles', 'A sailmaker’s palm and a roll of needles.', { mods: { sailmakerRate: 1.3 } }, 220, ['nessa', 1], 'brass'),
  sparecanvas: P('sailmaker', 'Spare canvas', 'Bolts of canvas to patch with.', { mods: { sailmakerCap: 15, speed: 0.995 } }, 280, ['nessa', 2], 'pale'),
  twine: P('sailmaker', 'Waxed twine', 'Twine waxed to sew quick and hold.', { mods: { sailmakerRate: 1.15, rigDamage: 0.97 } }, 260, null, 'fleck'),
  medicine: P('surgeon', 'Medicine chest', 'Bark, laudanum and lint.', { mods: { surgeon: 0.1 } }, 340, ['nessa', 2], 'brass'),
  amputation: P('surgeon', 'Amputation kit', 'Saws and knives, and a tourniquet.', { mods: { woundTime: 0.75 } }, 300, ['nessa', 2], 'brass'),
  loblolly: P('surgeon', 'Surgeon’s mate', 'A hand taken from the guns to help the surgeon.', { mods: { woundTime: 0.85, crew: 0.98 } }, 200, ['nessa', 1], 'fleck'),
  rifles: P('marines', 'Rifled muskets', 'Muskets rifled to carry farther.', { mods: { musketRange: 1.3, musketTime: 1.2 } }, 360, null, 'brass'),
  pouches: P('marines', 'Cartridge pouches', 'Paper cartridges in a pouch, to load quicker.', { mods: { musketTime: 0.8, musketHits: 0.9 } }, 240, ['nessa', 2], 'fleck'),
  tops: P('marines', 'Fighting tops', 'Marksmen posted in the tops.', { mods: { musketHits: 1.25, rigDamage: 1.05 } }, 300, ['nessa', 3], 'pale'),
  hammocks: P('quarters', 'Hammock rows', 'Hammocks slung closer.', { mods: { crew: 1.06 }, weight: 1.1 }, 240, ['nessa', 1], 'pale'),
  armschest: P('quarters', 'Arms chest', 'Cutlasses and pistols for every hand.', { mods: { boardPower: 1.08 }, weight: 1.1 }, 260, ['nessa', 2], 'brass'),
  call: P('bosun', 'Bosun’s call', 'A silver call the hands jump to.', { mods: { handling: 1.08, reload: 1.02 } }, 240, ['nessa', 1], 'brass'),
  watchbill: P('bosun', 'Watch bill', 'Each hand’s station written down, for every evolution.', { mods: { sailTime: 0.92, reload: 1.02 } }, 220, ['nessa', 2], 'pale'),
  // --- the hold ---
  dunnage: P('stowage', 'Dunnage and shoring', 'Timber to wedge the cargo, so it does not shift.', { mods: { cargoDrag: 0.8, hold: 0.96 } }, 220, ['tom', 1], 'pale'),
  stowplan: P('stowage', 'Stowage plan', 'Where everything goes, worked out.', { mods: { hold: 1.06, cargoDrag: 1.05 } }, 260, ['tom', 2], 'fleck'),
  ballast: P('stowage', 'Trimmed ballast', 'Her ballast shifted to trim her.', { mods: { speed: 1.01, hold: 0.97 } }, 240, ['tom', 2], 'fleck'),
  cargonets: P('stowage', 'Cargo nets', 'Nets to sling more in.', { mods: { hold: 1.04, cargoDrag: 1.03 } }, 200, ['tom', 1], 'pale'),
};

/** Which way each number a part changes is better: up (1) or down (-1); for the guns, and for the ship. */
const GUN_BETTER = { power: 1, reload: -1, spread: -1, range: 1, weight: -1, speed: 1, falloff: -1 };
const BETTER = { hull: 1, armor: -1, speed: 1, turn: 1, accelerationMod: 1, inertia: -1, rakeResist: -1, fireStart: -1, fireRate: -1, helmResponse: 1, sailTime: -1, rigDamage: -1,
  downwind: 1, upwind: 1, yardCrit: -1, mastDamage: -1, handling: 1, reload: -1, spread: -1, power: 1, crew: 1, repair: 1, surgeon: 1, hold: 1, jury: 1, weight: -1,
  chaseReload: -1, chaseArc: 1, swivelRange: 1, swivelHits: 1, swivelTime: -1, musketRange: 1, musketHits: 1, musketTime: -1, mortarReload: -1, mortarScatter: -1,
  bombHull: 1, bombFire: 1, grapnelReach: 1, grapnelSpeed: 1, grapnelHull: 1, boardPower: 1, ramHarm: 1, ramSelf: -1, heatFire: 1, sailmakerRate: 1, sailmakerCap: 1,
  juryTime: -1, woundTime: -1, cargoDrag: -1 };
/** Whether a change is a gain (> 0) or a cost (< 0). */
export const gainOf = (k, v, gun = false) => (ADDITIVE.has(k) && !gun ? v : v - 1) * ((gun ? GUN_BETTER : BETTER)[k] || 0);
/** How a part's change is said: what it does more, and less, a % for the share. */
const SAY = {
  power: ['hits % harder', 'hits % softer'], reload: ['reloads % faster', 'reloads % slower'], spread: ['groups % tighter', 'groups % looser'],
  range: ['reaches % farther', 'reaches % shorter'], weight: ['weighs % less', 'weighs % more'], falloff: ['keeps its punch % longer', 'loses its punch % sooner'],
  hull: ['+% hull', '-% hull'], armor: ['% less hull damage', '% more hull damage'], turn: ['turns % quicker', 'turns % slower'],
  accelerationMod: ['gathers way % quicker', 'gathers way % slower'], rakeResist: ['% less raking harm', '% more raking harm'],
  fireStart: ['fires start % less often', 'fires start % more often'], fireRate: ['fires spread % slower', 'fires spread % faster'],
  helmResponse: ['answers the helm % quicker', 'answers the helm % slower'], sailTime: ['sails set % faster', 'sails set % slower'],
  rigDamage: ['sails take % less damage', 'sails take % more damage'], downwind: ['% faster before the wind', '% slower before the wind'],
  yardCrit: ['yards break % less often', 'yards break % more often'], mastDamage: ['masts take % less damage', 'masts take % more damage'],
  handling: ['sails and capstan % quicker', 'sails and capstan % slower'], crew: ['room for % more crew', 'room for % fewer crew'],
  repair: ['repairs % faster', 'repairs % slower'], hold: ['% more hold', '% less hold'],
  chaseReload: ['chase guns reload % faster', 'chase guns reload % slower'], chaseArc: ['chase guns train % wider', 'chase guns train % narrower'],
  swivelRange: ['swivels reach % farther', 'swivels reach % shorter'], swivelHits: ['swivels hit % harder', 'swivels hit % softer'],
  swivelTime: ['swivels fire % faster', 'swivels fire % slower'], musketRange: ['muskets reach % farther', 'muskets reach % shorter'],
  musketHits: ['muskets hit % more', 'muskets hit % less'], musketTime: ['muskets fire % faster', 'muskets fire % slower'],
  mortarReload: ['the mortar loads % faster', 'the mortar loads % slower'], mortarScatter: ['bombs fall % closer', 'bombs fall % wider'],
  bombHull: ['bombs do % more harm', 'bombs do % less harm'], bombFire: ['bombs start % more fires', 'bombs start % fewer fires'],
  grapnelReach: ['grapnels reach % farther', 'grapnels reach % shorter'], grapnelSpeed: ['grapnels hold at % more speed', 'grapnels hold at % less speed'],
  boardPower: ['boarders fight % harder', 'boarders fight % weaker'], ramHarm: ['the ram does % more harm', 'the ram does % less harm'],
  ramSelf: ['her bow takes % less', 'her bow takes % more'], heatFire: ['hot shot starts % more fires', 'hot shot starts % fewer fires'],
  sailmakerRate: ['patches canvas % faster', 'patches canvas % slower'], juryTime: ['steps a spare % faster', 'steps a spare % slower'],
  woundTime: ['the wounded return % sooner', 'the wounded return % later'], cargoDrag: ['a full hold slows her % less', 'a full hold slows her % more'],
};
const SAY_ADD = {
  upwind: (v) => `points ${Math.round(v * 180 / Math.PI)}° closer to the wind`, jury: (v) => `${v} more spare`,
  surgeon: (v) => `${Math.round(v * 100)}% more of the hurt are only wounded`, grapnelHull: (v) => `grapnels board at ${v}% more hull`,
  sailmakerCap: (v) => `canvas patched up to ${v}% more`,
};
/** What a part does, in words: its gains first ('reloads 8% faster, groups 6% looser'). gun: said of a battery's numbers. */
export function partSays(w) {
  const W = WORK[w], gun = !!W.stats, fx = { ...(W.stats || W.mods) };
  if (W.weight) fx.weight = W.weight;
  const said = Object.entries(fx).map(([k, v]) => {
    const g = gainOf(k, v, gun);
    if (ADDITIVE.has(k) && !gun) return [g, SAY_ADD[k](v)];
    const words = gun && k === 'speed' ? ['the ball flies % faster', 'the ball flies % slower'] : !gun && k === 'speed' ? ['% faster', '% slower'] : SAY[k];
    return [g, words[g > 0 ? 0 : 1].replace('%', `${Math.round(Math.abs(v - 1) * 1000) / 10}%`)];
  });
  return said.sort((a, b) => b[0] - a[0]).map((s) => s[1]).join(', ');
}
for (const [w, W] of Object.entries(WORK)) {
  W.desc = `${W.name}: ${partSays(w)}.`;
  W.about = `${W.what} ${partSays(w).replace(/^./, (c) => c.toUpperCase())}.`;
}
/** The parts for a mount. */
export const partsOn = (mount) => Object.keys(WORK).filter((w) => WORK[w].on.includes(mount));

const PIECE = /^([a-z]+)(?:#([13]))?((?:\+[a-z]+)*)$/;
/** A piece's id taken apart: { base, grade, work }, or null if it isn't written as one. */
export function pieceOf(id) {
  const m = typeof id === 'string' ? PIECE.exec(id) : null;
  return m ? { base: m[1], grade: m[2] ? Number(m[2]) : SOUND, work: m[3] ? m[3].slice(1).split('+') : [] } : null;
}
/** The plain id of a piece, without its condition or parts: 'long#3+bored' is 'long'. */
export const baseOf = (id) => (typeof id === 'string' ? id.split(/[+#]/)[0] : id);
/** The parts in a piece: 'long+bored+sights' has ['bored', 'sights']. */
export const workOf = (id) => pieceOf(id)?.work || [];
/** A piece's condition (GRADES), which is how many parts it takes: a worn one 1, a sound one 2, a pristine one 3. */
export const gradeOf = (id) => pieceOf(id)?.grade ?? SOUND;
/** A piece's id from its parts, written the one way it always is. */
export const pieceId = (base, grade = SOUND, work = []) => base + (grade === SOUND ? '' : '#' + grade) + [...work].sort().map((w) => '+' + w).join('');
/** Whether part w goes on a plain battery (b, from the battery table) or fitting (u): it has the part's mount. */
export function workFits(w, b, u) {
  const m = Object.hasOwn(WORK, w) ? WORK[w] : null, piece = b || u;
  return !!m && !!piece?.mounts && !!m.stats === !!b && m.on.some((x) => piece.mounts.includes(x));
}
/** The id of a piece with one more part: in order, so the same piece is always written the same. */
export const withWork = (id, w) => pieceId(baseOf(id), gradeOf(id), [...workOf(id), w]);
/** The same piece in another condition. */
export const withGrade = (id, g) => pieceId(baseOf(id), g, workOf(id));
/** The parts of an id, if it is written as a piece of the table and its parts are allowed on it: in order, none twice, no more than its condition takes. */
function allowedPiece(id, plain, isBattery) {
  const pc = pieceOf(id);
  if (!pc || !Object.hasOwn(plain, pc.base) || pc.work.length > pc.grade || pieceId(pc.base, pc.grade, pc.work) !== id) return null;
  for (let i = 0; i < pc.work.length; i++) {
    if (i && pc.work[i] <= pc.work[i - 1]) return null;
    if (!workFits(pc.work[i], isBattery ? plain[pc.base] : null, isBattery ? null : plain[pc.base])) return null;
  }
  return pc;
}
/** What the parts in a piece are worth. */
const workValue = (work) => work.reduce((v, w) => v + WORK[w].price, 0);
const round = (v) => Math.round(v * 10000) / 10000;
function moddedBattery(id) {
  const pc = allowedPiece(id, BASE_BATTERY, true);
  if (!pc) return undefined;
  const { base, grade, work } = pc, B = BASE_BATTERY[base], out = { ...B, base, grade, work };
  for (const w of work) for (const [k, v] of Object.entries(WORK[w].stats)) out[k] = round(out[k] * v);
  out.value = Math.round(B.value * GRADES[grade].value) + workValue(work);
  out.desc = `${B.desc} ${work.map((w) => WORK[w].desc).join(' ')}`.trim();
  return out;
}
function moddedUpgrade(id) {
  const pc = allowedPiece(id, BASE_UPGRADES, false);
  if (!pc) return undefined;
  const { base, grade, work } = pc, U = BASE_UPGRADES[base], mods = { ...U.mods };
  let weight = U.weight;
  for (const w of work) {
    for (const [k, v] of Object.entries(WORK[w].mods)) mods[k] = round(!Object.hasOwn(mods, k) ? v : ADDITIVE.has(k) ? mods[k] + v : mods[k] * v);
    weight *= WORK[w].weight || 1;
  }
  return { ...U, base, grade, work, mods, weight: round(weight), value: Math.round(U.value * GRADES[grade].value) + workValue(work),
    desc: `${U.desc} ${work.map((w) => WORK[w].desc).join(' ')}`.trim() };
}
/**
 * A table that also answers for the modified pieces of the plain ones in it (made the first time they are asked for,
 * and kept). It can't be changed, as the plain table never was.
 */
function withMods(plain, make) {
  const made = new Map();
  const get = (k) => {
    if (Object.hasOwn(plain, k)) return plain[k];
    if (typeof k !== 'string' || !/[+#]/.test(k)) return undefined;
    if (!made.has(k)) made.set(k, make(k));
    return made.get(k);
  };
  return new Proxy(plain, {
    get: (t, k) => (typeof k === 'string' ? get(k) : t[k]),
    has: (t, k) => (typeof k === 'string' ? get(k) !== undefined : k in t),
    getOwnPropertyDescriptor: (t, k) => {
      if (typeof k !== 'string' || Object.hasOwn(t, k)) return Object.getOwnPropertyDescriptor(t, k);
      const v = get(k);
      return v === undefined ? undefined : { value: v, writable: false, enumerable: false, configurable: true };
    },
    set: () => false, defineProperty: () => false, deleteProperty: () => false,
  });
}
export const BATTERY = withMods(BASE_BATTERY, moddedBattery);
export const UPGRADES = withMods(BASE_UPGRADES, moddedUpgrade);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * How much of the wind's push she gets by how far off the wind she points
 * (0 straight into it, PI straight before it). Square-riggers are fastest on a
 * broad reach and make poor way to windward; fore-and-aft rigs point far
 * higher, about 45 degrees off, but are slower running dead before it.
 * Head to wind either still makes a little under half her speed, so she can
 * always get home; close-hauled she makes enough more that tacking still pays.
 */
export const POLARS = {
  square(off) {
    if (off < 0.6) return 0.42;
    if (off < 0.95) return 0.42 + (0.86 - 0.42) * smoothstep(0.6, 0.95, off);
    if (off < 1.35) return 0.86 + (0.95 - 0.86) * (off - 0.95) / 0.4;
    if (off < 1.85) return 0.95 + 0.05 * (off - 1.35) / 0.5;
    if (off < 2.4) return 1;
    return 1 - 0.15 * (off - 2.4) / (Math.PI - 2.4);
  },
  foreaft(off) {
    if (off < 0.42) return 0.5;
    if (off < 0.65) return 0.5 + (0.78 - 0.5) * smoothstep(0.42, 0.65, off);
    if (off < 1.1) return 0.78 + (0.95 - 0.78) * (off - 0.65) / 0.45;
    if (off < 1.8) return 0.95 + 0.05 * (off - 1.1) / 0.7;
    if (off < 2.4) return 1 - 0.05 * (off - 1.8) / 0.6;
    return 0.95 - 0.23 * (off - 2.4) / (Math.PI - 2.4);
  },
  // square sails forward and a fore-and-aft main (a brigantine): between the two
  mixed(off) { return 0.6 * POLARS.square(off) + 0.4 * POLARS.foreaft(off); },
};
// where the sails start to shake as she comes up into the wind: [fully drawing, fully luffing]
export const LUFF = { square: [1.05, 0.6], foreaft: [0.62, 0.3], mixed: [0.88, 0.48] };

export function defaultLoadout(cls = 'frigate') {
  return { cls, battery: CLASSES[cls].battery, upgrades: [] };
}

/** Guns a side for a class, from its art (the ports it has). */
export function gunCount(cls, manifest) {
  return manifest[CLASSES[cls].art].hull.guns.length;
}

/**
 * The numbers a loadout gives, and whether it is allowed (slots, duplicates,
 * tonnage). guns is how many guns a side the class carries (from its art).
 */
export function computeStats(loadout, guns) {
  const C = CLASSES[loadout.cls];
  const B = BATTERY[loadout.battery] || BATTERY[C.battery];
  const st = {
    cls: loadout.cls, name: C.name, rig: C.rig,
    hull: C.hull, crew: C.crew, speed: C.speed, turn: C.turn, inertia: C.inertia,
    reload: C.reload * B.reload, power: B.power, ballSpeed: B.speed, spread: B.spread, falloff: B.falloff,
    ammoTypes: [...B.ammoTypes], accelerationMod: 1,
    upwind: 0, downwind: 1, sailTime: 1, handling: 1, helmResponse: 1, armor: 1,
    range: B.range, volleyGap: B.volleyGap, volleyJitter: B.volleyJitter, flash: B.flash, smoke: B.smoke, recoil: B.recoil,
    rakeResist: 1, fireRate: 1, fireStart: 1,
    rigDamage: 1, yardCrit: 1, mastDamage: 1, jury: 0, chasers: 0, swivels: 0, marines: 0, boarder: 0, heated: 0, grapnels: 0, mortar: 0, hoist: 0, ram: 0,
    surgeon: 0, sailmaker: 0, repair: 1,
    // what parts change (src/ships.js WORK): the deck guns', boarders', ram's and specialists' own numbers
    chaseReload: 1, chaseArc: 1, swivelRange: 1, swivelHits: 1, swivelTime: 1, musketRange: 1, musketHits: 1, musketTime: 1,
    mortarReload: 1, mortarScatter: 1, bombHull: 1, bombFire: 1, grapnelReach: 1, grapnelSpeed: 1, grapnelHull: 0, boardPower: 1,
    ramHarm: 1, ramSelf: 1, heatFire: 1, sailmakerRate: 1, sailmakerCap: 0, juryTime: 1, woundTime: 1, cargoDrag: 1,
    hold: C.hold, secure: 0, guns, tonnage: C.tonnage,
    weight: B.weight * guns, value: C.value + B.value * guns,
  };
  for (const [k, v] of Object.entries(C.traits || {})) st[k] = ADDITIVE.has(k) ? st[k] + v : st[k] * v;
  const problems = [];
  const used = {};
  const seen = new Set();
  for (const id of loadout.upgrades) {
    const u = UPGRADES[id];
    if (!u) { problems.push(`Unknown upgrade ${id}`); continue; }
    if (seen.has(baseOf(id))) problems.push(`${BASE_UPGRADES[baseOf(id)].name} is fitted twice`);
    seen.add(baseOf(id));
    used[u.slot] = (used[u.slot] || 0) + 1;
    st.weight += u.weight;
    st.value += u.value;
    for (const [k, v] of Object.entries(u.mods)) st[k] = ADDITIVE.has(k) ? st[k] + v : st[k] * v;
  }
  for (const s of SLOTS) if ((used[s] || 0) > (C.slots[s] || 0)) problems.push(`Too many ${s} upgrades`);
  st.cargoSlots = Math.round((C.cargoSlots ?? Math.max(8, Math.round(C.hold / 2))) * st.hold / C.hold);
  st.load = st.weight / st.tonnage;
  if (st.load > 1.0001) problems.push(`Over her tonnage (${st.weight.toFixed(1)} of ${st.tonnage})`);
  // a laden ship sails and turns a little worse, and sits lower in the water
  const lf = clamp(st.load, 0, 1);
  st.speed *= 1.04 - 0.12 * lf;
  st.turn *= 1.04 - 0.15 * lf;
  st.draft = 0.8 * lf;
  st.hullMax = Math.round(st.hull);
  st.crewMax = Math.round(st.crew);
  st.armor = Math.max(0.4, st.armor);
  st.cargoWeightMax = st.cargoSlots * 20;
  st.acceleration = 0.55 * Math.pow(st.inertia, -0.35) * st.accelerationMod;
  st.used = used;
  st.problems = problems;
  st.ok = problems.length === 0;
  // her polar with any upgrades, and the angle that makes best way to windward
  const base = POLARS[C.rig];
  // sweeps or paddles keep her moving at a share of her speed whatever the wind
  st.oars = C.oars || 0;
  st.polar = (off) => {
    let v = base(Math.max(0, off + st.upwind * (1 - smoothstep(1.4, 1.9, off))));
    if (off > 1.9) v *= 1 + (st.downwind - 1) * smoothstep(1.9, 2.3, off);
    return Math.max(v, st.oars);
  };
  let best = 0, bestOff = 1;
  for (let o = 0.2; o < 1.7; o += 0.01) { const vmg = st.polar(o) * Math.cos(o); if (vmg > best) { best = vmg; bestOff = o; } }
  st.bestUpwind = bestOff;
  st.vmg = best;
  st.luff = LUFF[C.rig].map((v) => v - st.upwind);
  return st;
}

/** Is this a loadout a player may sail (well formed, a playable class, known parts)? */
export function validLoadout(l) {
  return !!l && typeof l === 'object' && OWNABLE.includes(l.cls) && Object.hasOwn(BATTERY, l.battery)
    && Array.isArray(l.upgrades) && l.upgrades.every((id) => typeof id === 'string' && Object.hasOwn(UPGRADES, id));
}

/**
 * The same loadout moved to another class: the battery is kept, and upgrades
 * are kept in order while each slot has room.
 */
export function moveLoadout(l, cls) {
  const room = { ...CLASSES[cls].slots };
  const upgrades = l.upgrades.filter((id) => (room[UPGRADES[id].slot] -= 1) >= 0);
  return { cls, battery: l.battery, upgrades };
}
