/**
 * The villages and towns of a voyage's shore (src/sim/maps.js, kind settled),
 * dealt with in peace. A captain who lies off one within hail, hove to or at
 * anchor, can:
 *
 *   trade    sell goods from her hold, buy what the place has to sell, and at
 *            a town hire hands from its men and have its yard patch her hull
 *            (slowly, and dearly, while she lies there: Voyage.dealings)
 *   explore  send a party inland, unarmed, for a while: it comes back with
 *            something (a find, men who'll sign on, news of a wreck, fresh
 *            water and fruit for the wounded). Once a place, a captain.
 *
 * What a place pays comes out of its strongbox (q.loot), in coin that goes into
 * her hold as piles of gold: it is hers only if she gets it home, like any
 * plunder. A raid (Voyage.land) carries off what is left in the strongbox, so
 * selling to a place and then raiding it gets her no more coin than the raid
 * alone would have, and the goods are gone. What a party is given exploring
 * comes out of the place too: its coin, its men.
 *
 * Each place wants a few trade goods (q.wants, from its map's list) and pays
 * well for those, little for other goods and less still for stores, gear and
 * parts; and the more of one thing it is sold, the less it pays for the next
 * (q.sold, shared by every captain on the voyage). It sells a little too
 * (q.stock): what it grows or makes, cheaply, and stores for a ship, dearly.
 * What she pays, she pays with coin aboard first and then from her purse, and
 * it is gone: it goes to the merchants, not into the strongbox.
 *
 * A town pays better than a village, and only a town has hands to hire and a
 * yard: a village has its boats and its fishing, no men to spare for the sea
 * (though a few may come away with a party that explores it) and no carpenters.
 * Raiding any place ends all that on the whole coast: word goes round, and no
 * village or town on the map will deal with the captain who did it again.
 *
 * The rules are here; the Voyage (src/sim/voyage.js) runs them and the parties.
 */
import { ITEMS, add, syncLayout, weight, canPack, takeLots, entryLeft, stowGold, spendCoin, coinAboard } from './inventory.js';
import { RARE_PLACES, rarePick } from './rares.js';

export const MARKETS = {
  //   want: share of a wanted good's price paid; goods: of any other trade good or curiosity; stores: of anything else
  //   (stores, shot, gear, parts); wants: how many goods it wants; hire: gold a man (0: none to hire); patch: gold a
  //   point of hull (0: no yard), up to patchTo%; explore: seconds the party is ashore; cheap: share of price it asks
  //   for what it makes; dear: for stores
  village: { want: 1.0, goods: 0.45, stores: 0.3, wants: 2, hire: 0, patch: 0, patchTo: 0, explore: 20, cheap: 0.7, dear: 1.35 },
  town: { want: 1.15, goods: 0.55, stores: 0.35, wants: 3, hire: 16, patch: 5, patchTo: 90, explore: 28, cheap: 0.8, dear: 1.15 },
};
export const PATCH_SECS = 1.2;          // seconds the yard takes over a point of hull, paid for as it is done
export const HIRE_KEEP = 0;             // men a place keeps back from hiring
export const GLUT = 0.1;                // each one of a thing a place is sold knocks this share off what it pays for the next
export const GLUT_FLOOR = 0.4;          // ...down to this share of its own price
/** What a place has for sale besides what it makes: [item, how many lots], for a ship's stores. */
export const STORES = {
  village: [['round_shot_1', 4], ['planks_1', 3], ['grog', 2]],
  town: [['round_shot_1', 8], ['chain_shot_1', 4], ['planks_2', 2], ['repair', 3], ['repair_large', 1], ['powder_keg', 2]],
};

const goodKind = (it) => it.kind === 'loot';
/** What a place pays for the next one of an item, a full lot of it, or 0 if it won't buy it. */
export function salePrice(q, id) {
  const m = MARKETS[q.kind], it = ITEMS[id];
  if (!m || !it || it.kind === 'battery' || it.kind === 'gold') return 0;
  const share = q.wants?.includes(id) ? m.want : goodKind(it) ? m.goods : m.stores;
  const glut = Math.max(GLUT_FLOOR, 1 - GLUT * (q.sold?.[id] || 0));
  return Math.max(1, Math.floor(it.price * share * glut));
}
/** What a place asks for one lot of what it sells: what it makes is cheap, stores for a ship dear. */
export function buyPrice(q, id) {
  const m = MARKETS[q.kind], it = ITEMS[id];
  if (!m || !it) return 0;
  return Math.max(1, Math.ceil(it.price * (goodKind(it) ? m.cheap : m.dear)));
}

/**
 * What a place wants and what it sells, drawn once when the voyage is laid out. made: the trade goods it makes (the
 * Voyage's SITE_GOODS for its kind); wants: its map's list (maps.js); rnd: the place's own seeded random.
 */
export function market(kind, made, wants, rnd) {
  const m = MARKETS[kind];
  if (!m) return {};
  const pool = [...new Set(wants || [])].filter((id) => ITEMS[id] && !made.includes(id));
  const want = [];
  while (want.length < m.wants && pool.length) want.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  const stock = {};
  // what it makes: a village one of its goods, a town two
  const own = made.filter((id) => ITEMS[id]);
  for (let i = 0; i < (kind === 'town' ? 2 : 1) && own.length; i++) {
    const id = own.splice(Math.floor(rnd() * own.length), 1)[0];
    stock[id] = (kind === 'town' ? 3 : 2) + Math.floor(rnd() * 3);
  }
  for (const [id, n] of STORES[kind]) if (ITEMS[id]) stock[id] = n;
  return { wants: want, stock, sold: {} };
}

/**
 * Will this place deal with this captain now? null if it will, or why not. raided: the name of the place she raided on
 * this voyage, if any (word of it goes round the whole coast).
 */
export function refusal(q, p, raided = null) {
  if (!MARKETS[q.kind]) return `${q.name} has nothing to trade`;
  if (q.sacked) return `${q.name} is a burned-out ruin: nobody left to deal with`;
  if (q.raider) return `${q.name} is fighting off a landing party`;
  if (q.foes?.has(p.profile.uid)) return `The people of ${q.name} remember your last visit and won't deal with you`;
  if (raided) return `Word of what you did at ${raided} has reached ${q.name}: nobody on this coast will deal with you`;
  return null;
}

/** Pay a place: with the coin in her hold first, then from her purse. false (and nothing paid) if she hasn't enough. */
export function pay(p, cost) {
  const inv = p.profile.inventory, aboard = coinAboard(inv);
  if (aboard + (p.profile.gold || 0) < cost) return false;
  const paid = spendCoin(inv, Math.min(aboard, cost));
  p.profile.gold -= cost - paid;
  return true;
}
/** The gold she can pay a place with: coin aboard and her purse. */
export const purse = (p) => coinAboard(p.profile.inventory) + (p.profile.gold || 0);

/** One sold, at a place: take a lot from her hold and put its price aboard in coin. The price paid, or 0 if it wouldn't go. */
function sellOne(p, q, id) {
  const inv = p.profile.inventory, s = p.ship, full = ITEMS[id].count || 1;
  const price = salePrice(q, id);
  const before = structuredClone(inv);
  const lots = takeLots(inv, 'cargo', id, 1);
  if (!lots.length) {
    // not laid out in the hold (an old save): take it off the count
    if (!(inv.cargo[id] > 0)) return 0;
    add(inv.cargo, id, -1);
  }
  const value = Math.max(1, Math.floor(price * (lots.length ? entryLeft(lots[0]) / full : 1)));
  if (value > q.loot || stowGold(inv, value, s.holdMax - s.cargo, s) < value) {
    for (const k of Object.keys(inv)) delete inv[k];
    Object.assign(inv, before);
    return 0;
  }
  q.loot -= value;
  (q.sold ||= {})[id] = (q.sold[id] || 0) + 1;
  return value;
}

/** A trade at a place: act sell (item, n), buy (item, n), hire (n) or patch. Says how it went. */
export function deal(world, p, q, msg, say) {
  const s = p.ship, prof = p.profile, m = MARKETS[q.kind];
  if (msg.act === 'sell') {
    const id = String(msg.item || ''), have = prof.inventory.cargo[id] || 0;
    const n = Math.min(have, Math.max(1, Math.floor(Number(msg.n) || 1)));
    if (!have) return say('You have none of that aboard');
    if (!salePrice(q, id)) return say(`Nobody in ${q.name} will buy that`);
    syncLayout(prof.inventory, s);
    let sold = 0, value = 0;
    while (sold < n) { const v = sellOne(p, q, id); if (!v) break; sold++; value += v; }
    syncLayout(prof.inventory, s);
    if (!sold) return say(salePrice(q, id) > q.loot ? `${q.name} has no more coin to pay for it` : 'There is no room in the hold for the coin');
    world.emit({ t: 'trade', to: p.id, site: q.id, x: q.x, y: q.y });
    world.siteChanged(q);
    const short = sold < n ? (q.loot < salePrice(q, id) ? `: their coin is spent` : ': no room in the hold for more coin') : '';
    return say(`Sold ${sold} ${ITEMS[id].name.toLowerCase()} in ${q.name} for ${value} gold, in coin in your hold${short}`);
  }
  if (msg.act === 'buy') {
    const id = String(msg.item || ''), left = q.stock?.[id] || 0;
    if (!left) return say(`${q.name} has none of that to sell`);
    const want = Math.min(left, Math.max(1, Math.floor(Number(msg.n) || 1))), price = buyPrice(q, id);
    let got = 0;
    for (; got < want; got++) {
      if (purse(p) < price) break;
      if (!stow(p, { [id]: 1 })) break;
      pay(p, price);
      q.stock[id]--;
    }
    if (!q.stock[id]) delete q.stock[id];
    if (!got) return say(purse(p) < price ? `They want ${price} gold for it` : 'There is no room in the hold for it');
    world.emit({ t: 'trade', to: p.id, site: q.id, x: q.x, y: q.y });
    world.siteChanged(q);
    return say(`Bought ${got} ${ITEMS[id].name.toLowerCase()} in ${q.name} for ${got * price} gold`);
  }
  if (msg.act === 'hire') {
    if (!m.hire) return say(`Nobody in ${q.name} can be spared for the sea: you'll find hands to hire in a town`);
    const want = Math.max(1, Math.floor(Number(msg.n) || 1));
    const n = Math.min(want, Math.max(0, q.people - HIRE_KEEP), Math.floor(s.crewMax - s.crew), Math.floor(purse(p) / m.hire));
    if (q.people <= HIRE_KEEP) return say(`No more men in ${q.name} want to go to sea`);
    if (s.crew >= s.crewMax) return say('She has all the hands she can berth');
    if (n <= 0) return say(`Each man wants ${m.hire} gold to sign on`);
    pay(p, n * m.hire);
    s.crew += n; q.people -= n;
    world.siteChanged(q);
    return say(`${n} ${n === 1 ? 'man signs' : 'men sign'} on for ${n * m.hire} gold`);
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
 * A tribe's camp (maps.js, kind tribe) has nothing to trade and nothing worth a raid: a captain can only send a party
 * ashore to explore it, unarmed, once. It's a gamble. They may take the party in and send it back with gifts (goods
 * of the coast, now and then a curiosity), tend her wounded, or show it a wreck; the camp may be empty when it gets
 * there; or they may want nothing to do with armed strangers off a ship and come at it out of the trees. Word of a
 * raid on the coast reaches them too, and makes that likelier.
 */
export const TRIBE = Object.freeze({
  explore: 24,              // seconds the party is ashore
  attack: 0.35,             // the chance they drive it off...
  attackRaided: 0.6,        // ...if she has raided a village or town on this coast
  lost: [2, 5],             // men lost when they do (some only wounded: damage.js, loseCrew)
  gifts: ['pearls', 'fruit', 'cacao', 'spices', 'mahogany', 'sugar', 'tobacco'],
});

/**
 * What a party sent to a tribe's camp comes back with, rolled once (roll: 0..1). raided: has she raided a place on
 * this coast. Returns { text, attack?: men lost, items?, heal?, rumour? }: the Voyage gives it to her.
 */
export function tribeFind(q, s, roll = Math.random(), raided = false, pick = (a) => a[Math.floor(Math.random() * a.length)]) {
  const A = raided ? TRIBE.attackRaided : TRIBE.attack;
  if (roll < A) {
    const [lo, hi] = TRIBE.lost, n = lo + Math.floor(Math.random() * (hi - lo + 1));
    return { attack: n, text: raided
      ? `Word of your raid has reached the ${q.name}: they come at your party out of the trees and drive it back to the boats`
      : `The ${q.name} want nothing to do with armed strangers off a ship: they come at your party out of the trees and drive it back to the boats` };
  }
  const u = (roll - A) / (1 - A);
  if (u < 0.12) {
    const id = rarePick('village');
    if (id) return { items: { [id]: 1 }, text: `The ${q.name} take your party in, and their headman sends it back with a gift: ${ITEMS[id].name.toLowerCase()}` };
  }
  if (u < 0.62 || (u < 0.75 && !(s.wounded > 0))) {
    const goods = TRIBE.gifts.filter((k) => ITEMS[k]), a = pick(goods), b = pick(goods);
    const items = a === b ? { [a]: 2 } : { [a]: 1, [b]: 1 };
    const said = Object.keys(items).map((k) => ITEMS[k].name.toLowerCase()).join(' and ');
    return { items, text: `The ${q.name} take your party in, feed it, and send it back with ${said}` };
  }
  if (u < 0.75) return { heal: true, text: `The ${q.name} take your party in and their healers tend your wounded: they are on their feet again` };
  if (u < 0.88) return { rumour: true, text: `A fisherman of the ${q.name} takes your party up a headland and points out a wreck` };
  return { text: `The camp of the ${q.name} is empty when your party gets there, the fire still warm. They come back with nothing` };
}

/**
 * What an exploring party comes back with, rolled once (roll: 0..1). Returns
 * { text, items?, men?, heal?, gold?, rumour? }: the Voyage gives it to her.
 */
export function exploreFind(q, s, roll = Math.random(), pick = (a) => a[Math.floor(Math.random() * a.length)]) {
  const town = q.kind === 'town';
  // now and then the party comes back with a curiosity it was offered (src/sim/rares.js)
  if (roll < RARE_PLACES.market.chance) {
    const id = rarePick('market');
    if (id) return { items: { [id]: 1 }, text: `Your party comes back from ${q.name} with something odd: ${ITEMS[id].name.toLowerCase()}, ${town ? 'bought from a sailor down on his luck' : 'traded for a knife and some news'}` };
  }
  if (roll < 0.32 && ITEMS.pearls) {
    // only what the game has: the item list changes, and a find must never name something that isn't
    const id = pick((town ? ['pearls', 'jewels', 'tobacco', 'indigo', 'rum', 'repair_large', 'repair', 'boost'] : ['fruit', 'fruit', 'sugar', 'cacao', 'mahogany', 'pearls', 'repair', 'boost']).filter((k) => ITEMS[k]));
    return { items: { [id]: 1 }, text: `Your party comes back from ${q.name} with ${ITEMS[id].name.toLowerCase()}, ${town ? 'bought cheap in the market' : 'given in return for news of the world'}` };
  }
  if (roll < 0.55) return { rumour: true, text: `${town ? 'Sailors in the taverns' : 'Fishermen'} at ${q.name} tell of a wreck` };
  // the men who go with her are the place's own: there are that many fewer to hire, or to sign on after a raid
  if (roll < 0.75 && s.crew < s.crewMax && (q.people ?? Infinity) > 0) {
    const men = Math.min(s.crewMax - s.crew, town ? 3 : 2, q.people ?? Infinity);
    return { men, text: `${men} ${men === 1 ? 'young man' : 'young men'} of ${q.name} come back with your party to see the world` };
  }
  if (s.wounded > 0) return { heal: true, text: `Fresh water, fruit and a night ashore at ${q.name}: your wounded are on their feet again` };
  // ...and the coin, out of its strongbox
  const gold = Math.min(town ? 60 : 30, Math.max(0, Math.floor(q.loot ?? Infinity)));
  if (gold <= 0) return { rumour: true, text: `${town ? 'Sailors in the taverns' : 'Fishermen'} at ${q.name} tell of a wreck` };
  return { gold, text: `A merchant at ${q.name} pays ${gold} gold in coin for news of the shipping` };
}
