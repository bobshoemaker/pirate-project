import { TRADERS, progress, ownerOf, offerInfo, sellPrice, TIERS, buys, goodsOf, FENCE, TIER_BONUS, REP_GOLD, contractById, saleValue } from '../sim/traders.js';
import { ITEMS, iconFor, AMMO_SUPPLIES } from '../sim/inventory.js';
import { isRare, RARE_FENCE, RARES, RARITIES, rareRep } from '../sim/rares.js';
import { WORK, GRADES, CLASSES, defaultLoadout } from '../ships.js';
import { shipCarousel } from './carousel.js';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const portrait=(id,cls='')=>`<img class="trader-portrait ${cls}" src="assets/traders/${id}.png" alt="Portrait of ${TRADERS[id].name}">`;
const button=(label,action,attrs='',disabled=false)=>`<button data-action="${action}" ${attrs} ${disabled?'disabled':''}>${label}</button>`;
const roman=n=>['I','II','III'][n-1];
/**
 * A gun's or fitting's part sockets, as a row of little gold sockets: one for each its condition gives it (worn one,
 * sound two, pristine three), a red stone set in each that holds a part and the rest empty.
 */
export function slotPips(id,cls='item-slots'){
 const d=ITEMS[id];if(!d?.grade)return '';
 const n=d.work.length,title=`${GRADES[d.grade].name}: ${n} of ${d.grade} part socket${d.grade>1?'s':''} filled${n?` (${d.work.map(w=>WORK[w].name).join(', ')})`:''}`;
 return `<span class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${Array.from({length:d.grade},(_,i)=>`<i class="${i<n?'on':''}"></i>`).join('')}</span>`;
}
/** What a trader's Sell page offers to buy, in the order it is shown: trade goods first, then rare finds. */
export function sellOffered(p,id) {
 const stash=p.inventory.stash;
 return [...Object.entries(stash).filter(([item,n])=>n>0&&!isRare(item)&&buys(id,item)).sort(([a],[b])=>(ownerOf(a)===id?0:1)-(ownerOf(b)===id?0:1)),
   ...Object.entries(stash).filter(([item,n])=>n>0&&isRare(item))].map(([item])=>item);
}
/**
 * `held` is what the Sell page has offered since it was opened (the ledger keeps it): a good sold out since then keeps its
 * place, marked Sold, so the next offer does not slide under the pointer and get sold by a second click.
 */
export function traderMenu(p,id,section='stock', filter='All', inventory='', pick=0, held=[]) {
 if(!TRADERS[id])return `<div class="trader-intro"><small>THE HIDEOUT EXCHANGE</small><h3>Choose a trader</h3><p>Sell wanted goods and complete contracts to unlock more stock.</p></div><div class="trader-directory">${Object.entries(TRADERS).map(([key,t])=>{const s=progress(p.traders?.[key],key);return `<button class="trader-door" data-action="trader" data-trader="${key}">${portrait(key)}<span><small>${esc(t.role)}</small><strong>${esc(t.name)}</strong><em>Tier ${roman(s.tier)} · ${s.rep} reputation</em></span></button>`;}).join('')}</div>`;
 const t=TRADERS[id],state=progress(p.traders?.[id],id),stash=p.inventory.stash;
 const next=TIERS[state.tier];
 const contracts=state.active.map(a=>{
  const c=contractById(a.id),ready=a.have>=c.n,done=state.done[c.id]||0;
  return `<article class="trader-contract ${ready?'ready':''}"><small>${ready?'DONE · CLAIM YOUR REWARD':'CONTRACT · TIER '+roman(c.tier)}${done?` · DONE ${done}× BEFORE`:''}</small><h4>${esc(c.name)}</h4><p>${esc(c.text)}.</p><div class="bar thin"><i style="width:${Math.round(100*a.have/c.n)}%"></i></div><p><b>${a.have} / ${c.n}</b> · Reward <b>+${c.rep} reputation</b></p>${button(ready?`Claim · +${c.rep} reputation`:'Not done yet','claim',`data-trader="${id}" data-contract="${c.id}"`,!ready)}</article>`;
 }).join('');
 const category=o=>id==='elias'?'Ships':Object.values(AMMO_SUPPLIES).flat().includes(o.item)?'Ammo':
   ({battery:'Guns',equipment:'Fittings',part:'Parts',supply:'Stores',consumable:'Supplies'})[ITEMS[o.item].kind];
 const categories=[...new Set(t.offers.map(category))];
 if(!categories.includes(filter)) filter='All';
 const filters=categories.length<2?'':`<nav class="stock-filters" aria-label="Filter stock">${['All',...categories].map(k=>button(k,'category',`data-category="${k}" aria-pressed="${filter===k}"`)).join('')}</nav>`;
 const tile=o=>{
   const d=offerInfo(id,o), locked=state.tier<o.tier, ship=id==='elias', def=ITEMS[o.item];
   const reason=locked?`Tier ${roman(o.tier)} locked`:ship&&p.fleet.count>=p.fleet.capacity?'Fleet full':p.gold<d.price?`Short ${d.price-p.gold} gold`:'';
   return `<button class="stock-tile" data-action="reviewOrder" data-item="${o.item}" data-trader="${id}"
     ${!locked&&!ship?'data-source="stock"':''} ${ship?`data-tip-title="${esc(d.name)}" data-tip="${esc(d.description)}"`:''}
     aria-label="${esc(d.name)} · ${d.price} gold${reason?' · '+reason:''}" aria-disabled="${locked}">
     <img src="assets/inventory/${ship?o.item+'-deck':iconFor(o.item)}.png" alt="">
     <span class="stock-count">×${def?.count||1}</span><strong>${esc(d.name)}</strong><span class="price">${d.price} gold</span>
     <span class="short"${reason?` title="${reason}"`:''}>${reason.replace(/^(Short \d+) gold$/,'$1')}</span></button>`;
 };
 const offers=t.offers.filter(o=>filter==='All'||category(o)===filter);
 const available=offers.filter(o=>o.tier<=state.tier);
 const stock=filters+`<div class="stock-grid">${available.map(tile).join('')||'<p>No unlocked stock in this category.</p>'}</div>`+
   [2,3].filter(n=>n>state.tier).map(n=>{
     const locked=offers.filter(o=>o.tier===n);
     if(!locked.length)return '';
     const preview=n===state.tier+1?locked.slice(0,2).map(o=>esc(offerInfo(id,o).name)).join(', '):'';
     return `<details data-tier="${n}"><summary>Tier ${roman(n)} · ${TIERS[n-1]-state.rep} more reputation · ${locked.length} locked${preview?' — '+preview:''}</summary><div class="stock-grid">${locked.map(tile).join('')}</div></details>`;
   }).join('');
 // the fleet broker shows his ships one at a time, in 3D on the water (the ledger mounts the stage: src/client/inventory.js)
 // the fleet broker shows his ships one at a time, in 3D (src/client/carousel.js; the ledger mounts the ship)
 const brokerStock=()=>{
   const n=t.offers.length,i=((pick%n)+n)%n,o=t.offers[i],d=offerInfo(id,o),c=CLASSES[o.item],locked=state.tier<o.tier;
   const reason=locked?`Tier ${roman(o.tier)} · ${TIERS[o.tier-1]-state.rep} more reputation`:p.fleet.count>=p.fleet.capacity?'Fleet full: sell a ship in Fleet':p.gold<d.price?`Short ${d.price-p.gold} gold`:'';
   const card=`<div class="sc-head"><div><small>Tier ${roman(o.tier)} · ${esc(c.rig==='square'?'Square-rigged':c.rig==='foreaft'?'Fore-and-aft':'Mixed rig')}</small><h4>${esc(d.name)}</h4></div><span class="price">${d.price} gold</span></div>
       <p>${esc(c.blurb||'')}</p>
       <p class="sc-facts"><span>Hull <b>${c.hull}</b></span><span>Crew <b>${c.crew}</b></span><span>Cargo <b>${c.cargoSlots} cells</b></span></p>
       <div class="sc-acts">${button(locked?'Locked':`Buy · ${d.price} gold`,'reviewOrder',`data-item="${o.item}" data-trader="${id}"`,!!reason)}${reason?`<span class="short">${esc(reason)}</span>`:'<small>Joins your fleet; your active ship stays as she is.</small>'}</div>`;
   return shipCarousel({label:'Ships for sale',action:'brokerPick',index:i,tabs:t.offers.map(q=>offerInfo(id,q).name),ship:{cls:o.item,loadout:defaultLoadout(o.item)},card});
 };
 const onOffer=sellOffered(p,id),shown=[...held.filter(item=>!stash[item]||onOffer.includes(item)),...onOffer.filter(item=>!held.includes(item))];
 const soldRow=(item,tag)=>`<article class="trader-offer locked sold"><img src="assets/inventory/${iconFor(item)}.png" alt=""><div>${tag?`<small>${tag}</small>`:''}<h4>${esc(ITEMS[item].name)}</h4><p>Sold · none left in your stash</p>${button('Sold','sold','',true)}</div></article>`;
 const sell=shown.filter(item=>!isRare(item)).map(item=>[item,stash[item]||0]).map(([item,n])=>{if(!n)return soldRow(item,ownerOf(item)!==id?`${esc(TRADERS[ownerOf(item)].name)} pays more`:'');const each=sellPrice(item,p.traders,id,p.faction),fenced=ownerOf(item)!==id,one=saleValue(p.inventory,item,1,each),all=saleValue(p.inventory,item,n,each);return `<article class="trader-offer"><img src="assets/inventory/${iconFor(item)}.png" alt=""><div>${fenced?`<small>${esc(TRADERS[ownerOf(item)].name)} pays more</small>`:''}<h4>${esc(ITEMS[item].name)}</h4><p>${n} in stash · ${each} gold per full lot</p>${button('Sell one · '+one+' gold','tradeSell',`data-item="${item}" data-trader="${id}"`)} ${n>1?button(`Sell all · ${all} gold`,'tradeSell',`data-item="${item}" data-trader="${id}" data-qty="${n}"`):''}</div></article>`;}).join('');
 // rare finds (src/sim/rares.js): who wants each is for the captain to find out by showing it round
 // its rarity, in its color, where a tag names it
 const kind=item=>`<b class="rarity" style="color:${RARITIES[RARES[item].rarity].color}">${RARITIES[RARES[item].rarity].name.toUpperCase()} FIND</b>`;
 const notes=p.rares||{},sellRow=(item,n,each,tag,extra='')=>`<article class="trader-offer"><img src="assets/inventory/${iconFor(item)}.png" alt=""><div>${tag?`<small>${tag}</small>`:''}<h4>${esc(ITEMS[item].name)}</h4><p>${n} in stash · ${each} gold each${extra}</p>${button('Sell one','tradeSell',`data-item="${item}" data-trader="${id}"`)} ${n>1?button(`Sell all · ${n*each} gold`,'tradeSell',`data-item="${item}" data-trader="${id}" data-qty="${n}"`):''}</div></article>`;
 const curios=shown.filter(isRare).map(item=>[item,stash[item]||0]).map(([item,n])=>{
  if(!n)return soldRow(item,kind(item));
  const known=notes.known?.[item],refused=notes.tried?.[item]?.includes(id),name=esc(ITEMS[item].name);
  if(known===id)return sellRow(item,n,sellPrice(item,p.traders,id,p.faction),`${kind(item)} · WANTED HERE`,` · ${rareRep(item)} reputation each`);
  if(known&&id!=='tom')return '';
  const fence=Math.floor(ITEMS[item].price*RARE_FENCE),ask=!known&&!refused?button('Show it','showRare',`data-item="${item}" data-trader="${id}"`):'';
  // Tom may want it himself and pay in full, so he names no price until he has seen it
  if(id==='tom'&&(known||refused))return sellRow(item,n,fence,known?`${kind(item)} · ${esc(TRADERS[known].name)} pays more`:`${kind(item)} · No one pays more`);
  if(id==='tom')return `<article class="trader-offer"><img src="assets/inventory/${iconFor(item)}.png" alt=""><div><small>${kind(item)}</small><h4>${name}</h4><p>${n} in stash · he’ll buy it for ${fence} gold each, or pay more if it’s something he wants. Show it to him to find out.</p>${ask}</div></article>`;
  return `<article class="trader-offer ${refused?'locked':''}"><img src="assets/inventory/${iconFor(item)}.png" alt=""><div><small>${kind(item)}</small><h4>${name}</h4><p>${n} in stash · ${refused?`${esc(t.name)} has no use for it.`:`Does ${esc(t.name)} want it?`}</p>${ask}</div></article>`;
 }).join('');
 const standing=`<div class="trader-standing"><b>Tier ${roman(state.tier)}</b> · ${state.rep}${next?' / '+next:''} reputation
   <div class="bar"><i style="width:${state.tier===3?100:Math.round(100*(state.rep-TIERS[state.tier-1])/(next-TIERS[state.tier-1]))}%"></i></div></div>`;
 const guidance=id==='elias'?`Ships join your fleet. Sell inactive ships in Fleet.`: 'Drag to a clear slot or select an item to review. R rotates while dragging.';
 return `<div class="trader-room"><section class="trader-counter" aria-label="Trader inventory">
   <div class="merchant-head">${portrait(id)}<div><h3>${esc(t.name)}</h3>${standing}</div></div>
   <nav class="trader-sections" aria-label="${t.name} menu">${[['stock','Buy'],['sell','Sell'],['contracts',`Contracts${state.active.some(a=>a.have>=contractById(a.id).n)?' ●':''}`]].map(([key,label])=>button(label,'traderSection',`data-section="${key}" class="${section===key?'active':''}"`)).join('')}</nav>
   <div class="counter-scroll">
   ${section==='contracts'?`<p>Return home to record progress. Claim a reward to open a new contract.</p><div class="trader-contracts">${contracts||'<p>Nothing more to ask of you for now.</p>'}</div>`:section==='sell'?`<p>Only goods stored in your stash can be sold here. ${id==='tom'?'Old Tom buys any trade good, but only the ones he wants himself earn reputation.':'Goods this trader wants earn reputation as well as gold.'}</p><div class="trader-offers">${sell||(curios?'':`<p>${id==='elias'?'Sell inactive ships in Fleet.':'No matching goods in your stash. Unload recovered cargo or visit another specialist.'}</p>`)}</div>${curios?`<h4 class="trader-group">Rare finds · no trader says what they want: show each one around to find a buyer</h4><div class="trader-offers">${curios}</div>`:''}`:id==='elias'?`<p>${guidance}</p>${brokerStock()}`:`<p>${guidance}</p>${stock}`}
   <details class="merchant-info"><summary>About ${esc(t.name)} · Earning reputation</summary>
     <blockquote>“${esc(t.greeting)}”</blockquote><p>Sell wanted goods and claim contracts to unlock new stock.</p>${goodsOf(id).length?`<p>Wants ${goodsOf(id).map(g=>esc(ITEMS[g].name.toLowerCase())).join(', ').replace(/, ([^,]*)$/,' and $1')}: full price${state.tier>1?` +${(state.tier-1)*TIER_BONUS}%`:''}, and 1 reputation for every ${REP_GOLD} gold.</p>`:''}${id==='tom'?`<p>Fences any other trade goods at ${Math.round(FENCE*100)}% of their price. Utility fittings sell back at half price.</p>`:''}${id==='nessa'?'<p>Crew fittings are roles and accommodations. New quarters may need the ship’s recrew service.</p>':''}</details>
   </div>
 </section>${inventory}</div>`;
}
