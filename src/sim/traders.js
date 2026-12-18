/** One catalog for server validation and merchant menus. */
import { ITEMS, add, entryId, entryLeft, takeLots, plainItem, turnEntry, pack, fits } from './inventory.js';
import { CLASSES, WORK } from '../ships.js';
import { setContracts } from './deeds.js';
import { RARES, RARE_FENCE, isRare, rareRep, rareNotes } from './rares.js';
import { FENCE_BONUS } from './sides.js';
const stock = (tier, ids) => ids.split(' ').map(item => ({item,tier}));
const fittings = (tier, ids) => stock(tier,ids).map(v=>({...v,item:'upgrade_'+v.item}));
/** The parts a trader sells (src/ships.js WORK sold), at the tier each is sold at. */
const partStock = (t) => Object.keys(WORK).filter(w => WORK[w].sold?.[0]===t).map(w => ({item:'part_'+w,tier:WORK[w].sold[1]})).sort((a,b)=>a.tier-b.tier);
export const TIERS = [0,100,300];
export const TRADERS = {
 mara:{name:'Mara Vane',role:'Shipwright',greeting:'A sound hull. True guns. Come home in one piece.',offers:[...stock(1,'battery_light battery_medium battery_falconet'),...fittings(1,'stern canvas swivels grapnels'),...stock(2,'battery_heavy battery_carronade battery_culverin'),...fittings(2,'oak bulkheads pumps magazine slings locks maneuvering sprinter ribs hoist furnace ram'),...stock(3,'battery_long'),...fittings(3,'copper chasers racing ironbands mortar'),...partStock('mara')]},
 inez:{name:'Inez Salcedo',role:'Quartermaster',greeting:'Pack for the voyage you intend to survive.',offers:[...stock(1,'repair fire_buckets canvas_bolt round_shot_1 chain_shot_1 grapeshot_1 swivel_shot_1 mortar_shell_1 planks_1'),...stock(2,'boost grog tallow surgeon_chest planks_2'),...stock(3,'repair_large spare_spar smoke_pots powder_keg planks_3'),...partStock('inez')]},
 elias:{name:'Elias Rook',role:'Fleet broker',greeting:'Every hull has a future. Choose yours.',offers:[...stock(1,'sloop'),...stock(2,'brig'),...stock(3,'frigate')]},
 nessa:{name:'Nessa Bell',role:'Crew recruiter',greeting:'Good hands make the difference between wreck and return.',offers:[...fittings(1,'quarters carpenter'),...fittings(2,'gunners sailmaker surgeon bosun'),...fittings(3,'marines'),...partStock('nessa')]},
 tom:{name:'Old Tom',role:'Supplies & black market',greeting:'Useful things. Unusual things. All have their price.',offers:[...fittings(1,'hold'),...fittings(2,'spars studding'),...fittings(3,'tight'),...partStock('tom')]},
};
export const trader = id => Object.hasOwn(TRADERS,id) ? TRADERS[id] : null;
/**
 * Who wants each trade good (src/sim/inventory.js, kind 'loot'): that trader buys it at its full price, more as they
 * trust you (TIER_BONUS a tier past the first). Old Tom, the fence, buys any trade good, and the ones that are not his
 * at FENCE of their price.
 */
export const GOOD_BUYERS = Object.freeze({
 iron:'mara', mahogany:'mara', pine_tar:'mara',
 fruit:'inez', sugar:'inez', spices:'inez',
 silk:'elias', indigo:'elias', cacao:'elias',
 rum:'nessa', tobacco:'nessa',
 jewels:'tom', pearls:'tom', silver:'tom',
});
export const FENCE = 0.75;
export const TIER_BONUS = 10;     // percent
/** The trade goods a trader wants, in the order of the list. */
export const goodsOf = id => Object.keys(GOOD_BUYERS).filter(g => GOOD_BUYERS[g]===id);
/** Whether a trader will buy a thing: what is theirs, and Old Tom any trade good. */
export const buys = (id,item) => ownerOf(item)===id || (id==='tom' && ITEMS[item]?.kind==='loot');
/** Whether a trader will look at a thing to say if they want it: any trader, any rare find (src/sim/rares.js). */
export const shows = (id,item) => Object.hasOwn(TRADERS,id) && isRare(item);
/**
 * Reputation with each trader is earned two ways: by selling them the trade goods they want (REP_GOLD gold of their
 * price to a point of it; Old Tom gives none for what he only fences), and by doing their contracts (CONTRACTS). It
 * never goes down. Their tier, and what they will sell, goes up with it: TIERS is the reputation each tier needs.
 *
 * A trader always has up to ACTIVE contracts open, picked from their list among those their tier allows, the ones done
 * fewest times first. What a captain does counts on them (src/sim/deeds.js); one done is claimed at the hideout for its
 * reputation, and another takes its place.
 */
export const REP_GOLD = 10;
export const ACTIVE = 2;
const contract = (id, tier, name, text, deed, n, rep) => Object.freeze({ id, tier, name, text, deed, n, rep });
export const CONTRACTS = Object.freeze({
 mara: [
  contract('mara_salvage', 1, 'Timber from the wrecks', 'Salvage 2 shipwrecks', 'salvage', 2, 30),
  contract('mara_sound', 1, 'Bring her home in one piece', 'Return home from a voyage with your hull above 50%', 'escape_sound', 1, 25),
  contract('mara_mod', 1, 'Try something new', 'Fit 3 parts into your guns or equipment. Each must be a part and item pairing you have not fitted before', 'mod', 3, 30),
  contract('mara_fort', 2, 'Test the guns', 'Raid 2 forts or outposts', 'raid_fort', 2, 50),
  contract('mara_navy', 2, 'Against the King’s ships', 'Sink 2 warships', 'sink_navy', 2, 60),
  contract('mara_castle', 3, 'Breach the walls', 'Raid a castle', 'raid_castle', 1, 80),
 ],
 inez: [
  contract('inez_search', 1, 'Nothing left behind', 'Search 4 cargo crates from sunken ships', 'search', 4, 25),
  contract('inez_explore', 1, 'Fresh water and news', 'Go ashore and explore 2 towns or villages', 'explore', 2, 25),
  contract('inez_full', 1, 'A full hold', 'Return home from a voyage with your hold at least half full', 'escape_full', 1, 30),
  contract('inez_escape', 2, 'Back again and again', 'Return home safely from 3 voyages', 'escape', 3, 50),
  contract('inez_village', 2, 'Supplies from ashore', 'Raid 2 villages', 'raid_village', 2, 50),
  contract('inez_rich', 3, 'A rich return', 'Return home from 2 voyages with 400 gold or more aboard', 'escape_rich', 2, 80),
 ],
 elias: [
  contract('elias_merchant', 1, 'Clear the competition', 'Sink 2 merchant ships', 'sink_merchant', 2, 30),
  contract('elias_board', 1, 'Ships for the yard', 'Capture a ship by boarding it', 'board', 1, 30),
  contract('elias_prize', 1, 'A prize to sell', 'Bring a captured ship home', 'prize_home', 1, 40),
  contract('elias_prizes', 2, 'A fleet of prizes', 'Bring 2 captured ships home', 'prize_home', 2, 60),
  contract('elias_navy', 2, 'Fewer patrols', 'Sink 3 warships', 'sink_navy', 3, 60),
  contract('elias_treasure', 3, 'The galleon', 'Take or sink the treasure galleon', 'treasure', 1, 100),
 ],
 nessa: [
  contract('nessa_board', 1, 'Steel for the boarders', 'Capture 2 ships by boarding them', 'board', 2, 35),
  contract('nessa_recruit', 1, 'New hands', 'Recruit 6 crew at sea: castaways, prisoners freed in raids, or islanders', 'recruit', 6, 30),
  contract('nessa_village', 1, 'Hands from the villages', 'Raid a village', 'raid_village', 1, 25),
  contract('nessa_town', 2, 'Recruits from town', 'Raid a town', 'raid_town', 1, 50),
  contract('nessa_pirate', 2, 'Settle old scores', 'Sink 3 pirate ships', 'sink_pirate', 3, 55),
  contract('nessa_veterans', 3, 'Veterans', 'Capture 4 ships by boarding them', 'board', 4, 80),
 ],
 tom: [
  contract('tom_rich', 1, 'Something to sell', 'Return home from a voyage with 400 gold or more aboard', 'escape_rich', 1, 30),
  contract('tom_pirate', 1, 'Rivals', 'Sink 2 pirate ships', 'sink_pirate', 2, 30),
  contract('tom_fort', 1, 'The strongroom', 'Raid a fort or outpost', 'raid_fort', 1, 35),
  contract('tom_town', 2, 'A quiet word in town', 'Raid a town', 'raid_town', 1, 50),
  contract('tom_castle', 2, 'The governor’s silver', 'Raid a castle', 'raid_castle', 1, 70),
  contract('tom_treasure', 3, 'Spanish silver', 'Take or sink the treasure galleon', 'treasure', 1, 100),
 ],
});
const CONTRACT_BY_ID = new Map(Object.values(CONTRACTS).flat().map((c) => [c.id, c]));
export const contractById = (id) => CONTRACT_BY_ID.get(id) || null;
setContracts(contractById);
/** The tier a trader's reputation earns. */
export const tierOf = (rep) => TIERS.filter((t) => rep >= t).length;
const count = (n) => (Number.isSafeInteger(n) && n > 0 ? Math.min(n, 1e6) : 0);
/** Open new contracts in the free places, the ones done fewest times first, among those the tier allows. */
function refill(st, id) {
 while (st.active.length < ACTIVE) {
  const open = (CONTRACTS[id] || []).filter((c) => c.tier <= st.tier && !st.active.some((a) => a.id === c.id));
  if (!open.length) break;
  const next = open.reduce((best, c) => ((st.done[c.id] || 0) < (st.done[best.id] || 0) ? c : best));
  st.active.push({ id: next.id, have: 0 });
 }
}
/**
 * A trader's standing with a captain, from what was saved: { v: 2, rep, tier, active: [{ id, have }], done: { id: n } }.
 * A captain from before reputation was earned this way has the reputation their old deliveries had unlocked.
 */
export function progress(saved, id) {
 let rep = 0;
 if (saved?.v === 2) rep = count(saved.rep);
 else {
  let n = 0;
  for (let i = 1; i <= 2; i++) { if (!Array.isArray(saved?.completed) || !saved.completed.includes(`${id}_${i}`)) break; n++; }
  rep = TIERS[n];
 }
 const done = {};
 for (const [k, n] of Object.entries(saved?.v === 2 && saved.done ? saved.done : {})) if (contractById(k)?.id.startsWith(id + '_') && count(n)) done[k] = count(n);
 const active = [];
 for (const a of saved?.v === 2 && Array.isArray(saved.active) ? saved.active : []) {
  const c = contractById(a?.id);
  if (c && c.id.startsWith(id + '_') && !active.some((b) => b.id === c.id) && active.length < ACTIVE) active.push({ id: c.id, have: Math.min(c.n, count(a.have)) });
 }
 const st = { v: 2, rep, tier: tierOf(rep), active, done };
 refill(st, id);
 return st;
}
/** Reputation earned with a trader: their tier goes up with it, and they may have more contracts to offer. Returns words for a new tier. */
export function earnRep(profile, id, n) {
 const st = profile.traders[id] = progress(profile.traders[id], id), was = st.tier;
 st.rep = Math.min(1e6, st.rep + Math.max(0, Math.floor(n)));
 st.tier = tierOf(st.rep);
 refill(st, id);
 return st.tier > was ? ` ${TRADERS[id].name} trusts you more: tier ${['I', 'II', 'III'][st.tier - 1]}.` : '';
}
export function initTraders(profile) {
 profile.traders=Object.fromEntries(Object.keys(TRADERS).map(id=>[id,progress(profile.traders?.[id],id)]));
 profile.rares=rareNotes(profile.rares,Object.keys(TRADERS));
 return profile.traders;
}
export function ownerOf(id) {
 if(ITEMS[id]?.kind==='loot')return GOOD_BUYERS[id] || RARES[id]?.buyer || 'tom';
 if(ITEMS[id]?.kind==='part'&&!WORK[id.slice(5)]?.sold)return 'tom';     // a part found at sea only: the fence buys it
 id=plainItem(id);      // a modified piece is bought back by whoever sells the plain one
 if(id==='upgrade_strongbox')return 'mara';
 return Object.keys(TRADERS).find(t=>TRADERS[t].offers.some(o=>o.item===id)) || null;
}
export function offerInfo(id,offer) {
 const d=id==='elias'?CLASSES[offer.item]:ITEMS[offer.item];
 return {...offer,name:d.name,price:id==='elias'?d.value:d.price,description:id==='elias'?`${d.cargoSlots} cargo cells. Standard battery included. Added to your fleet without changing your active vessel.`:d.description};
}
/**
 * What a trader pays for one of a thing (to: the trader; by default whoever wants it). side: the captain's side; one of
 * the Brethren is paid FENCE_BONUS more for plunder (src/sim/sides.js).
 */
export function sellPrice(id,state={},to=ownerOf(id),side=null) {
 const d=ITEMS[id];if(!d)return 0;
 if(d.kind!=='loot')return Math.floor(d.price/2);
 const more=side==='pirate'?1+FENCE_BONUS:1;
 if(to!==ownerOf(id))return to!=='tom'?0:Math.floor(d.price*(isRare(id)?RARE_FENCE:FENCE)*more);
 return Math.floor(d.price*(100+(progress(state[to],to).tier-1)*TIER_BONUS)/100*more);
}
/** Quote the same last lots that takeLots removes, including partially spent supplies. */
export function saleValue(inv, item, qty, each) {
 const lots=(inv.layout?.stash||[]).filter(e=>e&&entryId(e)===item).slice(-qty);
 const full=ITEMS[item].count||1;
 return lots.length===qty?lots.reduce((v,e)=>v+Math.floor(each*entryLeft(e)/full),0):each*qty;
}

// Bound work for each order, including free equipment. The stash grows by whole chests.
export const ORDER_LIMIT = 99;
export function purchasePlan(profile, ship, msg) {
 const {trader:id, item, qty=1, index, turned=false, destination=msg.action==='ship'?'fleet':'stash'} = msg;
 const t=trader(id), offer=t?.offers.find(o=>o.item===item);
 if (!offer || msg.action!==(id==='elias'?'ship':'buy')) return {error:'That offer is not sold here'};
 if (progress(profile.traders[id],id).tier<offer.tier) return {error:`Requires ${t.name} tier ${offer.tier}`};
 if (!Number.isSafeInteger(qty)||qty<1||qty>ORDER_LIMIT) return {error:`Choose 1–${ORDER_LIMIT} whole lots`};
 const price=offerInfo(id,offer).price*qty;
 if (msg.revision!==undefined && msg.revision!==(profile.purchaseRevision||0)) return {error:'Order out of date. Check your inventory.'};
 if (msg.balance!==undefined && msg.balance!==profile.gold) return {error:'Gold changed. Review the order again.'};
 if (profile.gold<price) return {error:`Not enough gold. You need ${price-profile.gold} more.`};
 if (id==='elias') {
   if (qty!==1||destination!=='fleet'||index!==undefined) return {error:'Buy one vessel at a time for your fleet'};
   const f=profile.fleet;
   if (f.count>=f.capacity) return {error:'Fleet full. Sell an inactive vessel in Fleet.'};
   return {price,destination}; // buyVessel checks the authoritative berth count again.
 }
 const inv=profile.inventory, cargo=destination==='cargo';
 if ((!cargo && destination!=='stash') || typeof turned!=='boolean') return {error:'Choose your stash or cargo'};
 if (cargo && msg.vessel!==undefined && msg.vessel!==profile.fleet.activeId) return {error:'Active ship changed. Review the order again.'};
 const count=(inv[destination][item]||0)+qty;
 if (count>1000000) return {error:'Storage quantity limit reached'};
 const old=inv.layout[destination], draft=old.slice();
 const limit=cargo?ship.holdMax-(ship.cargo||0):Infinity, hold=cargo?ship:Infinity;
 if (index!==undefined) {
   const entry=turnEntry(item,turned);
   if (!Number.isSafeInteger(index)||index<0||(!cargo&&index>=old.length+60)||!fits(old,entry,index,destination,limit,hold))
     return {error:'No clear space there. Rotate with R or choose another slot.'};
   draft[index]=entry;
 }
 // Keep existing anchors and partial lots intact. Never repack around an occupied destination.
 const layout=pack({...inv[destination],[item]:count},destination,limit,draft,hold);
 if (!layout || draft.some((e,i)=>e&&layout[i]!==e)) return {error:'Not enough room. Free space or choose the stash.'};
 return {price,destination,layout,first:index??layout.findIndex((e,i)=>e&&!old[i])};
}

export function traderCommand(world,p,msg,say) {
 const {profile,ship}=p, inv=profile.inventory, t=trader(msg.trader);
 if(!p.inside || world.bases.get(p.atBase)?.owner!==profile.uid || ship.sinking || profile.fleet.pendingLoss)return say('Trade at your own hideout');
 if(!t)return say('Choose a trader');
 const state=profile.traders[msg.trader], current=progress(state,msg.trader),qty=msg.qty===undefined?1:msg.qty;
 if(!Number.isSafeInteger(qty)||qty<1||qty>1000000)return say('Choose a positive whole quantity');
 if(msg.action==='claim') {
  const st=profile.traders[msg.trader]=current, open=st.active.find(a=>a.id===msg.contract), c=open&&contractById(open.id);
  if(!c)return say('That contract is not open with this trader');
  if(open.have<c.n)return say(`Not done yet: ${open.have} of ${c.n}`);
  st.active=st.active.filter(a=>a!==open); st.done[c.id]=(st.done[c.id]||0)+1;
  const more=earnRep(profile,msg.trader,c.rep);
  return say(`Contract done: ${c.name}. +${c.rep} reputation with ${t.name}.${more}`);
 }
 if(msg.action==='show') {
  if(!shows(msg.trader,msg.item))return say('Only a rare find needs showing');
  if(!(inv.stash[msg.item]>0))return say('Bring it to the hideout: it must be in your stash');
  const notes=profile.rares=rareNotes(profile.rares,Object.keys(TRADERS)),name=ITEMS[msg.item].name.toLowerCase();
  if(ownerOf(msg.item)===msg.trader){notes.known[msg.item]=msg.trader;delete notes.tried[msg.item];return say(`${t.name} looks the ${name} over: "I’ll give you ${sellPrice(msg.item,profile.traders,msg.trader,profile.faction)} gold for that."`);}
  if(!notes.known[msg.item]){const no=notes.tried[msg.item]||=[];if(!no.includes(msg.trader))no.push(msg.trader);}
  return say(msg.trader==='tom'?`Old Tom has no use for the ${name} himself, but he’ll still buy it for ${sellPrice(msg.item,profile.traders,'tom',profile.faction)} gold.`:`${t.name} has no use for the ${name}.`);
 }
 if(msg.action==='sell') {
  if(!ITEMS[msg.item] || !buys(msg.trader,msg.item))return say('This trader does not buy that item');
  if((inv.stash[msg.item]||0)<qty)return say('Not enough items in storage');
  // a lot partly used (shot fired from it) fetches its share: the last lots in the stash go, as takeLots takes them
  const value=saleValue(inv,msg.item,qty,sellPrice(msg.item,profile.traders,msg.trader,profile.faction));
  if(!Number.isSafeInteger(profile.gold+value))return say('Gold limit reached');
  takeLots(inv,'stash',msg.item,qty);
  profile.gold+=value;
  // what a trader wants, sold to them, earns their trust: a point for each REP_GOLD gold of its price
  const rep=ownerOf(msg.item)===msg.trader&&ITEMS[msg.item].kind==='loot'?(isRare(msg.item)?rareRep(msg.item)*qty:Math.floor(ITEMS[msg.item].price*qty/REP_GOLD)):0;
  if(isRare(msg.item)&&ownerOf(msg.item)===msg.trader){const notes=profile.rares=rareNotes(profile.rares,Object.keys(TRADERS));notes.known[msg.item]=msg.trader;delete notes.tried[msg.item];}
  const more=rep?earnRep(profile,msg.trader,rep):'';
  return say(`Sold to ${t.name} for ${value} gold${rep?`, and ${rep} reputation`:''}.${more}`);
 }
 const plan=purchasePlan(profile,ship,msg);
 if(plan.error)return say(plan.error);
 if(msg.action==='ship') {
   if(!world.acquireVessel(p,msg.item,say))return;
 } else {
   inv.layout[plan.destination]=plan.layout;
   add(inv[plan.destination],msg.item,qty);
   profile.gold-=plan.price;
   say(`Bought ${qty} × ${ITEMS[msg.item].name} for ${plan.price} gold · ${plan.destination==='cargo'?'Cargo':'Stash'}`);
 }
 profile.purchaseRevision=(profile.purchaseRevision||0)+1;
}
