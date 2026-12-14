/**
 * The villages and towns of a voyage's shore (src/sim/maps.js, kind settled),
 * dealt with in peace. A captain who lies off one within hail, hove to or at
 * anchor, can:
 *
 *   trade    sell goods from her hold for gold into her purse, safe whatever
 *            happens to her after, at a share of what they'd fetch at home; hire
 *            hands from the men of the place; have the carpenters patch her hull
 *   explore  send a party inland, unarmed, for a while: it comes back with
 *            something (a find, men who'll sign on, news of a wreck, fresh
 *            water and fruit for the wounded). Once a place, a captain.
 *
 * A town pays better, has more hands to hire and a better yard than a village.
 * Raiding a place (Voyage.land) ends all that: its people won't deal with the
 * captain who raided it, and once it is sacked, with nobody.
 *
 * The rules are here; the Voyage (src/sim/voyage.js) runs them and the parties.
 */
import { ITEMS, add, syncLayout, weight, canPack, takeLots, entryLeft } from './inventory.js';
import { RARE_PLACES, raresAt } from './rares.js';

export const MARKETS = {
  //          sell: share of an item's price paid; hire: gold a man; patch: gold a point of hull, up to patchTo%;
  //          explore: seconds the party is ashore
  village: { sell: 0.45, hire: 22, patch: 5, patchTo: 70, explore: 20 },
  town: { sell: 0.6, hire: 16, patch: 3, patchTo: 90, explore: 28 },
};
export const PATCH_STEP = 10;           // points of hull the carpenters put back at a time
export const HIRE_KEEP = 0;             // men a place keeps back from hiring

/** What a place pays for one of an item, or 0 if it won't buy it. */
export function salePrice(kind, id) {
  const m = MARKETS[kind], it = ITEMS[id];
  if (!m || !it || it.kind === 'battery') return 0;
  return Math.max(1, Math.floor(it.price * m.sell));
}

/** Will this place deal with this captain now? null if it will, or why not. */
export function refusal(q, p) {
  if (!MARKETS[q.kind]) return `${q.name} has nothing to trade`;
  if (q.sacked) return `${q.name} is a burned-out ruin: nobody left to deal with`;
  if (q.raider) return `${q.name} is fighting off a landing party`;
  if (q.foes?.has(p.profile.uid)) return `The people of ${q.name} remember your last visit and won't deal with you`;
  return null;
}

/** A trade at a place: act sell (item, n), hire (n) or patch. Says how it went. */
export function deal(world, p, q, msg, say) {
  const s = p.ship, prof = p.profile, m = MARKETS[q.kind];
  if (msg.act === 'sell') {
    const id = String(msg.item || ''), have = prof.inventory.cargo[id] || 0;
    const n = Math.min(have, Math.max(1, Math.floor(Number(msg.n) || 1)));
    const price = salePrice(q.kind, id);
    if (!have) return say('You have none of that aboard');
    if (!price) return say(`Nobody in ${q.name} will buy that`);
    // the lots themselves, each fetching its share of a full one's price if some of it has been used
    syncLayout(prof.inventory, s);
    const lots = takeLots(prof.inventory, 'cargo', id, n), full = ITEMS[id].count || 1;
    if (lots.length < n) add(prof.inventory.cargo, id, lots.length - n);
    const value = lots.reduce((v, e) => v + Math.max(1, Math.floor(price * entryLeft(e) / full)), 0) + price * (n - lots.length);
    syncLayout(prof.inventory, s);
    prof.gold += value;
    world.emit({ t: 'trade', to: p.id, site: q.id, x: q.x, y: q.y });
    return say(`Sold ${n} ${ITEMS[id].name.toLowerCase()} in ${q.name} for ${value} gold`);
  }
  if (msg.act === 'hire') {
    const want = Math.max(1, Math.floor(Number(msg.n) || 1));
    const n = Math.min(want, Math.max(0, q.people - HIRE_KEEP), Math.floor(s.crewMax - s.crew), Math.floor(prof.gold / m.hire));
    if (q.people <= HIRE_KEEP) return say(`No more men in ${q.name} want to go to sea`);
    if (s.crew >= s.crewMax) return say('She has all the hands she can berth');
    if (n <= 0) return say(`Each man wants ${m.hire} gold to sign on`);
    s.crew += n; q.people -= n; prof.gold -= n * m.hire;
    world.siteChanged(q);
    return say(`${n} ${n === 1 ? 'man signs' : 'men sign'} on for ${n * m.hire} gold`);
  }
  if (msg.act === 'patch') {
    if (s.hull >= m.patchTo) return say(`The ${q.kind === 'town' ? 'yard' : 'carpenters'} at ${q.name} can do no more for her`);
    const pts = Math.min(PATCH_STEP, m.patchTo - s.hull), cost = Math.ceil(pts * m.patch);
    if (prof.gold < cost) return say(`The carpenters want ${cost} gold`);
    prof.gold -= cost; s.hull += pts; s.leak *= 0.5;
    world.emit({ t: 'trade', to: p.id, site: q.id, x: q.x, y: q.y });
    return say(`Patched: her hull is ${Math.round(s.hull)}% (${cost} gold)`);
  }
  return say('They don’t understand what you want');
}

/** What gets put in the hold, as far as it will go: items { id: n }. Returns how many went in. */
export function stow(p, items) {
  const s = p.ship, bag = p.profile.inventory.cargo;
  let room = s.holdMax - s.cargo - weight(bag), taken = 0;
  for (const [id, n0] of Object.entries(items)) {
    const unit = weight({ [id]: 1 });
    let n = Math.min(n0, Math.floor(room / unit));
    while (n > 0 && !canPack({ ...bag, [id]: (bag[id] || 0) + n }, s.holdMax - s.cargo, s)) n--;
    if (n > 0) { add(bag, id, n); add(items, id, -n); room -= n * unit; taken += n; }
  }
  if (taken) syncLayout(p.profile.inventory, s);
  return taken;
}

/**
 * What an exploring party comes back with, rolled once (roll: 0..1). Returns
 * { text, items?, men?, heal?, gold?, rumour? }: the Voyage gives it to her.
 */
export function exploreFind(q, s, roll = Math.random(), pick = (a) => a[Math.floor(Math.random() * a.length)]) {
  const town = q.kind === 'town';
  // now and then the party comes back with a curiosity it was offered (src/sim/rares.js)
  if (roll < RARE_PLACES.market.chance) {
    const id = pick(raresAt('market'));
    if (id) return { items: { [id]: 1 }, text: `Your party comes back from ${q.name} with something odd: ${ITEMS[id].name.toLowerCase()}, ${town ? 'bought from a sailor down on his luck' : 'traded for a knife and some news'}` };
  }
  if (roll < 0.32 && ITEMS.pearls) {
    // only what the game has: the item list changes, and a find must never name something that isn't
    const id = pick((town ? ['pearls', 'jewels', 'tobacco', 'indigo', 'rum', 'repair_large', 'repair', 'boost'] : ['fruit', 'fruit', 'sugar', 'cacao', 'mahogany', 'pearls', 'repair', 'boost']).filter((k) => ITEMS[k]));
    return { items: { [id]: 1 }, text: `Your party comes back from ${q.name} with ${ITEMS[id].name.toLowerCase()}, ${town ? 'bought cheap in the market' : 'given in return for news of the world'}` };
  }
  if (roll < 0.55) return { rumour: true, text: `${town ? 'Sailors in the taverns' : 'Fishermen'} at ${q.name} tell of a wreck` };
  if (roll < 0.75 && s.crew < s.crewMax) {
    const men = Math.min(s.crewMax - s.crew, town ? 3 : 2);
    return { men, text: `${men} ${men === 1 ? 'young man' : 'young men'} of ${q.name} come back with your party to see the world` };
  }
  if (s.wounded > 0) return { heal: true, text: `Fresh water, fruit and a night ashore at ${q.name}: your wounded are on their feet again` };
  const gold = town ? 60 : 30;
  return { gold, text: `A merchant at ${q.name} pays ${gold} gold for news of the shipping` };
}
