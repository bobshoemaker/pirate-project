/** One catalog for server validation and merchant menus. */
import { ITEMS, add, entryId, entryLeft, takeLots, plainItem } from './inventory.js';
import { CLASSES, WORK } from '../ships.js';
const stock = (tier, ids) => ids.split(' ').map(item => ({item,tier}));
const fittings = (tier, ids) => stock(tier,ids).map(v=>({...v,item:'upgrade_'+v.item}));
/** The parts a trader sells (src/ships.js WORK sold), at the tier each is sold at. */
const partStock = (t) => Object.keys(WORK).filter(w => WORK[w].sold?.[0]===t).map(w => ({item:'part_'+w,tier:WORK[w].sold[1]})).sort((a,b)=>a.tier-b.tier);
export const TIERS = [0,100,300];
export const TRADERS = {
 mara:{name:'Mara Vane',role:'Shipwright',greeting:'A sound hull. True guns. Come home in one piece.',offers:[...stock(1,'battery_light battery_medium battery_falconet'),...fittings(1,'stern canvas swivels grapnels'),...stock(2,'battery_heavy battery_carronade battery_culverin'),...fittings(2,'oak bulkheads pumps magazine slings locks maneuvering sprinter ribs hoist furnace ram'),...stock(3,'battery_long'),...fittings(3,'copper chasers racing ironbands mortar'),...partStock('mara')],deliveries:[{fruit:4,pearls:1},{fruit:6,jewels:2}],tasks:['Workshop provisions','A commission in emerald']},
 inez:{name:'Inez Salcedo',role:'Quartermaster',greeting:'Pack for the voyage you intend to survive.',offers:[...stock(1,'repair fire_buckets canvas_bolt round_shot_1 chain_shot_1 grapeshot_1 swivel_shot_1 mortar_shell_1 planks_1'),...stock(2,'boost grog tallow surgeon_chest planks_2'),...stock(3,'repair_large spare_spar smoke_pots powder_keg planks_3'),...partStock('inez')],deliveries:[{fruit:3},{fruit:6,pearls:2}],tasks:['Fresh provisions','A captain’s reserve']},
 elias:{name:'Elias Rook',role:'Fleet broker',greeting:'Every hull has a future. Choose yours.',offers:[...stock(1,'sloop'),...stock(2,'brig'),...stock(3,'frigate')],deliveries:[{fruit:6,pearls:2},{fruit:8,jewels:3}],tasks:['Provision the dockyard','The admiral’s commission']},
 nessa:{name:'Nessa Bell',role:'Crew recruiter',greeting:'Good hands make the difference between wreck and return.',offers:[...fittings(1,'quarters carpenter'),...fittings(2,'gunners sailmaker surgeon bosun'),...fittings(3,'marines'),...partStock('nessa')],deliveries:[{fruit:4,pearls:1},{fruit:6,pearls:2,jewels:1}],tasks:['Feed the dockhands','Win the veterans’ trust']},
 tom:{name:'Old Tom',role:'Chandler & fence',greeting:'Useful things. Unusual things. All have their price.',offers:[...fittings(1,'hold'),...fittings(2,'spars studding'),...fittings(3,'tight'),...partStock('tom')],deliveries:[{fruit:4,pearls:2},{fruit:6,jewels:2}],tasks:['A modest introduction','A valuable acquaintance']},
};
export const trader = id => Object.hasOwn(TRADERS,id) ? TRADERS[id] : null;
export function progress(saved,id) {
 const completed=[];
 for(let i=1;i<=2;i++) {const key=`${id}_${i}`;if(!Array.isArray(saved?.completed)||!saved.completed.includes(key))break;completed.push(key);}
 return {completed,rep:TIERS[completed.length],tier:completed.length+1};
}
export function initTraders(profile) {
 profile.traders=Object.fromEntries(Object.keys(TRADERS).map(id=>[id,progress(profile.traders?.[id],id)]));
 return profile.traders;
}
export function ownerOf(id) {
 if(ITEMS[id]?.kind==='loot')return 'tom';
 if(ITEMS[id]?.kind==='part'&&!WORK[id.slice(5)]?.sold)return 'tom';     // a part found at sea only: the fence buys it
 id=plainItem(id);      // a modified piece is bought back by whoever sells the plain one
 if(id==='upgrade_strongbox')return 'mara';
 return Object.keys(TRADERS).find(t=>TRADERS[t].offers.some(o=>o.item===id)) || null;
}
export function offerInfo(id,offer) {
 const d=id==='elias'?CLASSES[offer.item]:ITEMS[offer.item];
 return {...offer,name:d.name,price:id==='elias'?d.value:d.price,description:id==='elias'?`${d.cargoSlots} cargo cells. Standard battery included. Added to your fleet without changing your active vessel.`:d.description};
}
export function sellPrice(id,state={}) {
 const d=ITEMS[id];if(!d)return 0;
 return d.kind==='loot'?Math.floor(d.price*(100+(progress(state.tom,'tom').tier-1)*10)/100):Math.floor(d.price/2);
}
export function traderCommand(world,p,msg,say) {
 const {profile,ship}=p, inv=profile.inventory, t=trader(msg.trader);
 if(!p.inside || world.bases.get(p.atBase)?.owner!==profile.uid || ship.sinking || profile.fleet.pendingLoss)return say('Trade at your own hideout');
 if(!t)return say('Choose a trader');
 const state=profile.traders[msg.trader], current=progress(state,msg.trader),qty=msg.qty===undefined?1:msg.qty;
 if(!Number.isSafeInteger(qty)||qty<1||qty>1000000)return say('Choose a positive whole quantity');
 if(msg.action==='deliver') {
  const index=t.deliveries.findIndex((_,i)=>msg.contract===`${msg.trader}_${i+1}`);
  if(index<0 || index!==current.completed.length)return say('That contract is completed or not yet available');
  const needs=t.deliveries[index];
  if(!Object.entries(needs).every(([id,n])=>(inv.stash[id]||0)>=n))return say('Store all required delivery goods at home first');
  for(const [id,n] of Object.entries(needs))add(inv.stash,id,-n);
  profile.traders[msg.trader]=progress({completed:[...current.completed,msg.contract]},msg.trader);
  return say(`Delivery complete. ${t.name}: tier ${index+2} unlocked.`);
 }
 if(msg.action==='sell') {
  if(ownerOf(msg.item)!==msg.trader || !ITEMS[msg.item])return say('This trader does not buy that item');
  if((inv.stash[msg.item]||0)<qty)return say('Not enough items in storage');
  // a lot partly used (shot fired from it) fetches its share: the last lots in the stash go, as takeLots takes them
  const lots=(inv.layout?.stash||[]).filter(e=>e&&entryId(e)===msg.item).slice(-qty), each=sellPrice(msg.item,profile.traders), full=ITEMS[msg.item].count||1;
  const value=lots.length===qty?lots.reduce((v,e)=>v+Math.floor(each*entryLeft(e)/full),0):each*qty;
  if(!Number.isSafeInteger(profile.gold+value))return say('Gold limit reached');
  if(lots.length===qty)takeLots(inv,'stash',msg.item,qty);else add(inv.stash,msg.item,-qty);
  profile.gold+=value;return say(`Sold to ${t.name} for ${value} gold`);
 }
 const offer=t.offers.find(o=>o.item===msg.item);
 if(!offer || (msg.action==='ship')!==(msg.trader==='elias'))return say('That offer is not sold here');
 if(current.tier<offer.tier)return say(`Requires ${t.name} tier ${offer.tier}`);
 if(msg.action==='ship') {if(qty!==1)return say('Buy one vessel at a time');return world.acquireVessel(p,msg.item,say);}
 if(msg.action!=='buy')return say('Unknown trader action');
 const price=offerInfo(msg.trader,offer).price*qty;
 if(!Number.isSafeInteger(price)||profile.gold<price)return say('Not enough gold');
 if((inv.stash[msg.item]||0)+qty>1000000)return say('Storage quantity limit reached');
 profile.gold-=price;add(inv.stash,msg.item,qty);say(`Purchased from ${t.name}; stored in your stash`);
}
