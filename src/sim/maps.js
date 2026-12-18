/**
 * The voyage maps: real stretches of the world's coasts that captains sail
 * out to from the open world, compete over for loot, and must get out of
 * alive (src/sim/voyage.js). Three sizes, each in a different part of the world.
 *
 * Everything here is data, in longitude and latitude, so a map is easy to add
 * or move: tools/build_chart.mjs draws each map's coastline from Natural Earth
 * into assets/maps/<id>.js, and the voyage places what's listed on the real
 * shore at start-up.
 *
 *   size       'small' | 'medium' | 'large': how far across, how long a voyage lasts, how many captains
 *   bounds     the stretch of the world, in degrees
 *   climate    how the land looks: tropical, subtropical, mediterranean or northern
 *   waters     the seas its shipping comes from (WATERS in src/ships.js): who trades, raids and patrols there
 *   walls      the stone its forts are built of: stone, sand (limestone and whitewash), laterite or brick
 *   houses     how its villages are built: timber, white, thatch or tile
 *   islands    islets too small for the 1:10m coastline, drawn in: { lon, lat, rx, ry (km), a (degrees) }
 *   edges      the ways in and out, on the chart's edge: captains start at one and must reach one to get out
 *   sites      what's ashore: castles, forts and outposts to silence and storm, and villages and towns,
 *              which deal peaceably with a captain who comes in peace (src/sim/settlements.js) or can be raided
 *   tribes     where tribes live on its coast, or, where none did, others who camp along it (charcoal burners,
 *              shepherds, smugglers): { spots, settled, names, noun (what one is called: Tribe, or Camp), gifts }. Their camps are not on the chart: each
 *              map has spots places on its shore where a camp can stand (the same every time, src/sim/voyage.js
 *              placeCamps), and each voyage settled of them, at random, are the camps of tribes drawn from names.
 *              A captain finds one by sighting it; it can only be explored, and may welcome a party or drive it off
 *   lanes      the trade routes merchantmen sail, both ways: { name, via }, via a list of ways out and
 *              sites (by id) and [lon, lat] points, from one edge to another or to a harbour (src/sim/lanes.js)
 *   wants      the trade goods its villages and towns are short of: each wants a few of them, and pays well
 *              for those (src/sim/settlements.js)
 *   traffic    how many merchantmen, warships on patrol, pirates, fishing boats (out from its villages and
 *              towns) and coasters (between them) the map keeps at sea
 *
 * The names are the places' own (in the forms English charts of the time
 * gave them where there was one); what stands there is the game's.
 */

/** What each size means. width: art px across the map's longer side. minutes: how long a voyage lasts. */
import { makeFrame } from './chart.js';

export const SIZES = {
  small: { name: 'Small', width: 9500, minutes: 15, captains: 4 },
  medium: { name: 'Medium', width: 14500, minutes: 25, captains: 6 },
  large: { name: 'Large', width: 21000, minutes: 35, captains: 8 },
};

/**
 * How the land is painted under each climate (the terrain shader's uClime):
 * moist shifts the country towards lush (+) or dry (-), palms how many palms
 * stand along the beaches (0..1), cliffs how much of the coast is cliff (+) or
 * beach (-). The sea's own colour shifts with it: sea is a tint on the deep water.
 */
export const CLIMATES = {
  tropical: { name: 'Tropical', moist: 0.08, palms: 1, cliffs: -0.04, sea: [1, 1, 1] },
  subtropical: { name: 'Subtropical', moist: 0.04, palms: 0.45, cliffs: 0.02, sea: [0.95, 0.96, 0.8] },
  mediterranean: { name: 'Mediterranean', moist: -0.2, palms: 0.12, cliffs: 0.14, sea: [0.75, 0.9, 1.08] },
  northern: { name: 'Northern', moist: 0.05, palms: 0, cliffs: -0.08, sea: [0.56, 0.72, 0.76] },
};

/**
 * The kinds of site. hp: how much round shot its walls take before its guns
 * fall silent (a village has none); guns: how many it mounts; range: how far
 * they reach, in art px; loot: gold in its stores, [least, most];
 * people: prisoners in its cells (forts) or men who'll sign on (villages and towns),
 * [least, most]; storm: seconds a landing party needs ashore to take it.
 * settled: a village or a town, where people live and will trade, and can be raided.
 */
export const SITE_KINDS = {
  castle: { name: 'Castle', hp: 1300, guns: 8, range: 430, reload: 4, radius: 46, loot: [1100, 1700], people: [6, 10], storm: 50 },
  fort: { name: 'Fort', hp: 650, guns: 4, range: 390, reload: 4.5, radius: 32, loot: [450, 800], people: [3, 6], storm: 35 },
  outpost: { name: 'Outpost', hp: 250, guns: 2, range: 340, reload: 5, radius: 20, loot: [160, 320], people: [1, 3], storm: 22 },
  village: { name: 'Village', hp: 0, guns: 0, range: 0, reload: 0, radius: 34, loot: [140, 320], people: [3, 8], storm: 26, settled: true },
  town: { name: 'Town', hp: 0, guns: 0, range: 0, reload: 0, radius: 62, loot: [450, 850], people: [8, 14], storm: 45, settled: true },
  // a tribe's camp of round huts back from a beach: nothing to trade or plunder, only a party sent to explore, which
  // may be made welcome or driven off (src/sim/settlements.js, tribeFind)
  tribe: { name: 'Tribe', hp: 0, guns: 0, range: 0, reload: 0, radius: 26, loot: [0, 0], people: [10, 20], storm: 0, native: true },
};

export const MAPS = [
  // -------------------------------------------------------------------------
  {
    id: 'strait', name: 'The Strait of Gibraltar', size: 'small', region: 'Spain and the Barbary Coast',
    blurb: 'Eight miles of fast water between Europe and Africa. Every ship bound in or out of the Mediterranean must pass under the guns of the Rock.',
    bounds: { west: -6.1, east: -5.0, south: 35.72, north: 36.3 },
    climate: 'mediterranean', waters: ['mediterranean', 'atlantic'], walls: 'sand', houses: 'white',
    wants: ['spices', 'silk', 'pearls', 'iron', 'tobacco'],
    tribes: { spots: 7, settled: 4, names: ['Anjra', 'Wadras', 'Beni Hozmar', 'Beni Messaouar', 'Beni Said', 'Haouz', 'Beni Ider'] },
    edges: [
      { id: 'atlantic', name: 'The Atlantic', lon: -6.1, lat: 35.98 },
      { id: 'med', name: 'The Mediterranean', lon: -5.0, lat: 36.02 },
      { id: 'cadiz', name: 'The Gulf of Cádiz', lon: -6.1, lat: 36.26 },
    ],
    sites: [
      { id: 'gibraltar', kind: 'castle', name: 'Gibraltar', lon: -5.353, lat: 36.135, walls: 'stone' },
      { id: 'ceuta', kind: 'fort', name: 'Ceuta', lon: -5.31, lat: 35.89 },
      { id: 'tarifa', kind: 'fort', name: 'Tarifa', lon: -5.605, lat: 36.01 },
      { id: 'tangier', kind: 'fort', name: 'The Kasbah of Tangier', lon: -5.81, lat: 35.787 },
      { id: 'carnero', kind: 'outpost', name: 'Punta Carnero', lon: -5.425, lat: 36.077 },
      { id: 'algeciras', kind: 'town', name: 'Algeciras', lon: -5.45, lat: 36.128 },
      { id: 'ksar', kind: 'village', name: 'Ksar es-Seghir', lon: -5.555, lat: 35.845 },
      { id: 'benzu', kind: 'village', name: 'Benzú', lon: -5.37, lat: 35.915 },
      { id: 'barbate', kind: 'village', name: 'Barbate', lon: -5.92, lat: 36.185 },
      { id: 'zahara', kind: 'village', name: 'Zahara de los Atunes', lon: -5.845, lat: 36.135 },
      { id: 'castillejos', kind: 'village', name: 'Castillejos', lon: -5.34, lat: 35.84 },
    ],
    lanes: [
      { name: 'The Strait', via: ['atlantic', [-5.72, 35.955], [-5.4, 35.99], 'med'] },
      { name: 'The Cádiz Road', via: ['cadiz', [-5.9, 36.05], [-5.5, 35.98], 'med'] },
      { name: 'Into the Bay', via: ['med', [-5.36, 36.04], 'algeciras'] },
    ],
    traffic: { traders: 8, escorts: 0.3, patrols: 3, raiders: 4, fishers: 5, coasters: 2 },
  },
  // -------------------------------------------------------------------------
  {
    id: 'sound', name: 'The Sound', size: 'small', region: 'Denmark and Sweden',
    blurb: 'The narrow door to the Baltic. Kronborg makes every ship strike her topsails and pay the Sound Dues, and gray water hides the shoals.',
    bounds: { west: 12.3, east: 13.1, south: 55.5, north: 56.2 },
    climate: 'northern', waters: ['atlantic'], walls: 'stone', houses: 'timber',
    wants: ['spices', 'fruit', 'sugar', 'rum', 'tobacco', 'silk'],
    tribes: { spots: 6, settled: 4, noun: 'Camp', gifts: ['pine_tar', 'iron', 'fruit', 'rum', 'tobacco'], names: ['charcoal burners', 'peat cutters', 'seal hunters', 'smugglers', 'wreckers', 'eel fishers', 'deserters'] },
    islands: [{ lon: 12.69, lat: 55.907, rx: 2.4, ry: 1.3, a: 35 }, { lon: 12.73, lat: 55.62, rx: 1.2, ry: 0.7, a: 10 }],
    edges: [
      { id: 'kattegat', name: 'The Kattegat', lon: 12.5, lat: 56.2 },
      { id: 'baltic', name: 'The Baltic', lon: 12.85, lat: 55.5 },
      { id: 'koge', name: 'Køge Bay', lon: 12.38, lat: 55.5 },
    ],
    sites: [
      { id: 'kronborg', kind: 'castle', name: 'Kronborg', lon: 12.621, lat: 56.039 },
      { id: 'helsingborg', kind: 'fort', name: 'Helsingborg', lon: 12.694, lat: 56.047 },
      { id: 'landskrona', kind: 'fort', name: 'Landskrona Citadel', lon: 12.83, lat: 55.87 },
      { id: 'trekroner', kind: 'outpost', name: 'Trekroner', lon: 12.62, lat: 55.705 },
      { id: 'hven', kind: 'village', name: 'Tuna, on Hven', lon: 12.69, lat: 55.907 },
      { id: 'dragor', kind: 'village', name: 'Dragør', lon: 12.675, lat: 55.593 },
      { id: 'raa', kind: 'village', name: 'Råå', lon: 12.735, lat: 56.0 },
      { id: 'vedbaek', kind: 'village', name: 'Vedbæk', lon: 12.57, lat: 55.855 },
      { id: 'barseback', kind: 'village', name: 'Barsebäck', lon: 12.9, lat: 55.757 },
      { id: 'helsingor', kind: 'town', name: 'Helsingør', lon: 12.6, lat: 56.015 },
      { id: 'malmo', kind: 'town', name: 'Malmö', lon: 12.99, lat: 55.605 },
      { id: 'humlebaek', kind: 'village', name: 'Humlebæk', lon: 12.54, lat: 55.965 },
      { id: 'lomma', kind: 'village', name: 'Lomma', lon: 13.06, lat: 55.675 },
    ],
    lanes: [
      { name: 'The Sound', via: ['kattegat', [12.658, 56.04], [12.71, 55.85], [12.79, 55.62], 'baltic'] },
      { name: 'The Landskrona Road', via: ['kattegat', [12.66, 56.0], [12.76, 55.88], 'landskrona'] },
    ],
    traffic: { traders: 8, escorts: 0.35, patrols: 3, raiders: 3, fishers: 5, coasters: 2 },
  },
  // -------------------------------------------------------------------------
  {
    id: 'pearl', name: 'The Mouth of the Pearl River', size: 'medium', region: 'The coast of China',
    blurb: 'A maze of islands where the Pearl River meets the South China Sea: Portuguese Macao, junks bound up to Canton, and pirate fleets that answer to no emperor.',
    bounds: { west: 113.0, east: 114.5, south: 21.75, north: 22.85 },
    climate: 'subtropical', waters: ['southchina'], walls: 'brick', houses: 'tile',
    wants: ['iron', 'silver', 'spices', 'pine_tar', 'pearls'],
    tribes: { spots: 10, settled: 6, noun: 'Camp', gifts: ['pearls', 'silk', 'spices', 'fruit', 'sugar'], names: ['Hakka hill clan', 'Yao hill people', 'oyster farmers', 'salt makers', 'charcoal burners', 'lime burners', 'pearl divers', 'bamboo cutters'] },
    edges: [
      { id: 'scs', name: 'The South China Sea', lon: 113.65, lat: 21.75 },
      { id: 'lema', name: 'The Lema Channel', lon: 114.5, lat: 22.05 },
      { id: 'canton', name: 'Up to Canton', lon: 113.7, lat: 22.85 },
      { id: 'west', name: 'The Western Passage', lon: 113.0, lat: 21.85 },
    ],
    sites: [
      { id: 'macao', kind: 'castle', name: 'Macao, the Monte Fort', lon: 113.545, lat: 22.19, walls: 'sand' },
      { id: 'bogue', kind: 'fort', name: 'The Bocca Tigris', lon: 113.66, lat: 22.79 },
      { id: 'tungchung', kind: 'fort', name: 'Tung Chung Fort', lon: 113.94, lat: 22.29 },
      { id: 'tunglung', kind: 'outpost', name: 'Tung Lung Fort', lon: 114.29, lat: 22.25 },
      { id: 'chiwan', kind: 'outpost', name: 'Chiwan Battery', lon: 113.88, lat: 22.47 },
      { id: 'taio', kind: 'village', name: 'Tai O', lon: 113.86, lat: 22.255 },
      { id: 'cheungchau', kind: 'village', name: 'Cheung Chau', lon: 114.03, lat: 22.21 },
      { id: 'stanley', kind: 'village', name: 'Chek Chue', lon: 114.21, lat: 22.22 },
      { id: 'nantou', kind: 'town', name: 'Nantou', lon: 113.92, lat: 22.53 },
      { id: 'kowloon', kind: 'village', name: 'Kowloon', lon: 114.17, lat: 22.31 },
      { id: 'tsuenwan', kind: 'village', name: 'Tsuen Wan', lon: 114.12, lat: 22.37 },
      { id: 'muiwo', kind: 'village', name: 'Mui Wo', lon: 114.0, lat: 22.265 },
      { id: 'taipa', kind: 'village', name: 'Taipa', lon: 113.56, lat: 22.155 },
    ],
    lanes: [
      { name: 'The Canton River', via: ['scs', [113.65, 22.03], [113.79, 22.33], [113.74, 22.6], 'canton'] },
      { name: 'The Lema Channel', via: ['lema', [114.2, 22.12], [113.9, 22.2], [113.76, 22.45], 'canton'] },
      { name: 'The Western Passage', via: ['west', [113.3, 21.95], [113.62, 22.1], [113.75, 22.4], 'canton'] },
      { name: 'The Macao Road', via: ['scs', [113.6, 22.0], 'macao'] },
    ],
    traffic: { traders: 13, escorts: 0.35, patrols: 4, raiders: 5, fishers: 7, coasters: 4 },
  },
  // -------------------------------------------------------------------------
  {
    id: 'stmarie', name: 'Île Sainte-Marie', size: 'medium', region: 'The east coast of Madagascar',
    blurb: 'The long island off Madagascar where the Indiamen water on their way home from the East, with Antongil Bay to the north and its rivers and villages.',
    bounds: { west: 49.2, east: 50.4, south: -17.8, north: -15.3 },
    climate: 'tropical', waters: ['indian'], walls: 'laterite', houses: 'thatch',
    wants: ['iron', 'rum', 'silk', 'indigo', 'silver'],
    tribes: { spots: 10, settled: 6, names: ['Zafy Ibrahim', 'Zana-Malata', 'Antavaratra', 'Antatsimo', 'Ampasina forest clan', 'Mananara forest clan', 'Fenoarivo hill clan', 'Tamatave forest clan'] },
    edges: [
      { id: 'south', name: 'For the Mascarenes', lon: 49.95, lat: -17.8 },
      { id: 'east', name: 'The Indian Ocean', lon: 50.4, lat: -16.6 },
      { id: 'north', name: 'Round Cape Masoala', lon: 50.4, lat: -15.75 },
    ],
    sites: [
      { id: 'forbans', kind: 'fort', name: 'Île aux Forbans', lon: 49.83, lat: -16.995 },
      { id: 'foulpointe', kind: 'fort', name: 'Foulpointe', lon: 49.52, lat: -17.68 },
      { id: 'louisbourg', kind: 'castle', name: 'Louisbourg', lon: 49.74, lat: -15.45 },
      { id: 'larree', kind: 'outpost', name: 'Pointe à Larrée', lon: 49.85, lat: -16.8 },
      { id: 'albrand', kind: 'outpost', name: 'Pointe Albrand', lon: 49.98, lat: -17.12 },
      { id: 'fenerive', kind: 'town', name: 'Fénérive', lon: 49.41, lat: -17.38 },
      { id: 'ambodifotatra', kind: 'town', name: 'Ambodifotatra', lon: 49.84, lat: -16.9 },
      { id: 'ambodiforaha', kind: 'village', name: 'Ambodiforaha', lon: 49.96, lat: -16.86 },
      { id: 'antanambe', kind: 'village', name: 'Antanambe', lon: 49.72, lat: -16.45 },
      { id: 'mananara', kind: 'village', name: 'Mananara', lon: 49.77, lat: -16.17 },
      { id: 'soanierana', kind: 'village', name: 'Soanierana', lon: 49.585, lat: -16.92 },
      { id: 'lokintsy', kind: 'village', name: 'Lokintsy', lon: 49.92, lat: -16.75 },
      { id: 'manambolo', kind: 'village', name: 'Manambolo', lon: 49.8, lat: -15.75 },
    ],
    lanes: [
      { name: 'The Mascarene Run', via: ['south', [50.1, -17.3], [50.22, -16.55], 'east'] },
      { name: 'The Inner Channel', via: ['south', [49.65, -17.45], [49.72, -16.9], [49.75, -16.3], [49.8, -15.6], 'louisbourg'] },
      { name: 'The Masoala Road', via: ['north', [50.0, -15.85], [49.82, -16.2], [49.7, -16.9], [49.6, -17.5], 'foulpointe'] },
    ],
    traffic: { traders: 11, escorts: 0.3, patrols: 3, raiders: 5, fishers: 6, coasters: 4 },
  },
  // -------------------------------------------------------------------------
  {
    id: 'cyclades', name: 'The Cyclades', size: 'large', region: 'The Aegean Sea',
    blurb: 'A scatter of white islands in the Aegean: Venetian castles on the heights, galleys on patrol between them, and caïques running from harbor to harbor.',
    bounds: { west: 24.3, east: 26.1, south: 36.3, north: 37.65 },
    climate: 'mediterranean', waters: ['mediterranean'], walls: 'sand', houses: 'white',
    wants: ['spices', 'silk', 'sugar', 'iron', 'tobacco', 'pine_tar'],
    tribes: { spots: 14, settled: 8, noun: 'Camp', gifts: ['fruit', 'silk', 'spices', 'tobacco', 'sugar'], names: ['shepherds', 'goatherds', 'sponge divers', 'klephts', 'charcoal burners', 'Maniot exiles', 'lime burners', 'salt gatherers', 'beekeepers'] },
    edges: [
      { id: 'smyrna', name: 'For Smyrna', lon: 25.75, lat: 37.65 },
      { id: 'morea', name: 'The Myrtoan Sea', lon: 24.3, lat: 37.3 },
      { id: 'candia', name: 'For Candia', lon: 25.2, lat: 36.3 },
      { id: 'rhodes', name: 'For Rhodes', lon: 26.1, lat: 36.75 },
    ],
    sites: [
      { id: 'naxos', kind: 'castle', name: 'The Kastro of Naxos', lon: 25.376, lat: 37.106 },
      { id: 'tinos', kind: 'castle', name: 'Exombourgo', lon: 25.15, lat: 37.58, walls: 'stone' },
      { id: 'skaros', kind: 'fort', name: 'Skaros, Santorini', lon: 25.43, lat: 36.43 },
      { id: 'sifnos', kind: 'fort', name: 'The Kastro of Sifnos', lon: 24.745, lat: 36.975 },
      { id: 'antiparos', kind: 'outpost', name: 'The Kastro of Antiparos', lon: 25.08, lat: 37.04 },
      { id: 'amorgos', kind: 'outpost', name: 'Katapola Tower', lon: 25.86, lat: 36.83 },
      { id: 'mykonos', kind: 'village', name: 'Mykonos', lon: 25.33, lat: 37.45 },
      { id: 'ios', kind: 'village', name: 'Ios', lon: 25.28, lat: 36.73 },
      { id: 'naoussa', kind: 'village', name: 'Naoussa, Paros', lon: 25.24, lat: 37.125 },
      { id: 'adamas', kind: 'village', name: 'Adamas, Milos', lon: 24.42, lat: 36.73 },
      { id: 'serifos', kind: 'village', name: 'Livadi, Serifos', lon: 24.52, lat: 37.14 },
      { id: 'syros', kind: 'town', name: 'Ano Syros', lon: 24.94, lat: 37.44 },
      { id: 'parikia', kind: 'town', name: 'Parikia, Paros', lon: 25.14, lat: 37.085 },
      { id: 'kimolos', kind: 'village', name: 'Kimolos', lon: 24.57, lat: 36.795 },
      { id: 'folegandros', kind: 'village', name: 'Folegandros', lon: 24.92, lat: 36.62 },
      { id: 'kythnos', kind: 'village', name: 'Merichas, Kythnos', lon: 24.42, lat: 37.39 },
    ],
    lanes: [
      { name: 'The Rhodes Road', via: ['morea', [24.8, 37.22], [25.3, 36.95], [25.8, 36.8], 'rhodes'] },
      { name: 'The Candia Road', via: ['smyrna', [25.52, 37.38], [25.25, 36.95], [25.2, 36.55], 'candia'] },
      { name: 'The Tinos Channel', via: ['morea', [24.8, 37.35], [25.25, 37.4], 'smyrna'] },
      { name: 'The Naxos Run', via: ['rhodes', [25.7, 36.95], 'naxos'] },
    ],
    traffic: { traders: 17, escorts: 0.3, patrols: 6, raiders: 10, fishers: 12, coasters: 12 },
  },
  // -------------------------------------------------------------------------
  {
    id: 'malacca', name: 'The Strait of Malacca', size: 'large', region: 'The Malay Peninsula and Sumatra',
    blurb: 'The gateway between the Indian Ocean and the China Seas: Dutch guns at Malacca, a sultan up every river, and the richest lane of shipping in the world.',
    bounds: { west: 100.4, east: 104.4, south: 0.7, north: 3.6 },
    climate: 'tropical', waters: ['southchina', 'indian'], walls: 'laterite', houses: 'thatch',
    wants: ['iron', 'silver', 'silk', 'rum', 'indigo'],
    tribes: { spots: 14, settled: 8, names: ['Orang Laut', 'Orang Seletar', 'Orang Kuala', 'Orang Akit', 'Orang Suku Laut', 'Jakun', 'Temuan', 'Duano', 'Orang Kanaq', 'Orang Mantang'] },
    edges: [
      { id: 'andaman', name: 'The Andaman Sea', lon: 100.4, lat: 3.3 },
      { id: 'china', name: 'The Singapore Strait', lon: 104.4, lat: 1.25 },
      { id: 'riau', name: 'The Riau Islands', lon: 104.3, lat: 0.7 },
    ],
    sites: [
      { id: 'famosa', kind: 'castle', name: 'A Famosa, Malacca', lon: 102.25, lat: 2.19 },
      { id: 'johor', kind: 'fort', name: 'Johor Lama', lon: 104.02, lat: 1.47 },
      { id: 'lukut', kind: 'fort', name: 'Lukut', lon: 101.79, lat: 2.57 },
      { id: 'bengkalis', kind: 'outpost', name: 'Bengkalis', lon: 102.1, lat: 1.47 },
      { id: 'kukup', kind: 'outpost', name: 'Kukup', lon: 103.44, lat: 1.33 },
      { id: 'muar', kind: 'village', name: 'Muar', lon: 102.57, lat: 2.05 },
      { id: 'batupahat', kind: 'village', name: 'Batu Pahat', lon: 102.93, lat: 1.85 },
      { id: 'singapura', kind: 'village', name: 'Singapura', lon: 103.85, lat: 1.29 },
      { id: 'linggi', kind: 'village', name: 'Linggi', lon: 101.98, lat: 2.4 },
      { id: 'dumai', kind: 'village', name: 'Dumai', lon: 101.45, lat: 1.67 },
      { id: 'klang', kind: 'town', name: 'Klang', lon: 101.35, lat: 3.0 },
      { id: 'rupat', kind: 'village', name: 'Rupat', lon: 101.6, lat: 1.87 },
      { id: 'pontian', kind: 'village', name: 'Pontian', lon: 103.39, lat: 1.49 },
      { id: 'selangor', kind: 'village', name: 'Kuala Selangor', lon: 101.25, lat: 3.34 },
      { id: 'siak', kind: 'town', name: 'Siak', lon: 102.15, lat: 1.2 },
    ],
    lanes: [
      { name: 'The Strait', via: ['andaman', [101.2, 2.88], [101.9, 2.33], [102.6, 1.93], [103.5, 1.19], 'china'] },
      { name: 'The Riau Road', via: ['riau', [103.9, 1.0], [103.4, 1.2], [102.6, 1.92], 'famosa'] },
      { name: 'The Malacca Road', via: ['andaman', [101.3, 2.85], [102.0, 2.2], 'famosa'] },
    ],
    traffic: { traders: 18, escorts: 0.3, patrols: 6, raiders: 10, fishers: 12, coasters: 10 },
  },
];

export const MAP_BY_ID = Object.fromEntries(MAPS.map((m) => [m.id, m]));

/** A map's frame: true to scale at its middle latitude, its longer side SIZES[size].width art px. */
export function frameScale(map) {
  const b = map.bounds, lat0 = (b.south + b.north) / 2;
  const wide = (b.east - b.west) * Math.cos(lat0 * Math.PI / 180), tall = b.north - b.south;
  return SIZES[map.size].width / Math.max(wide, tall);
}

/** A map's frame (src/sim/chart.js makeFrame): how its longitude and latitude map onto world units. */
export const mapFrame = (map) => makeFrame(map.bounds, frameScale(map));
