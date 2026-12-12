import { TRADERS, progress, ownerOf, offerInfo, sellPrice, TIERS } from '../sim/traders.js';
import { ITEMS, iconFor, entryId } from '../sim/inventory.js';
import { workOptions, SHIPWRIGHT } from '../sim/workshop.js';
import { WORK, GRADES } from '../ships.js';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const portrait=(id,cls='')=>`<img class="trader-portrait ${cls}" src="assets/traders/${id}.png" alt="Portrait of ${TRADERS[id].name}">`;
const button=(label,action,attrs='',disabled=false)=>`<button data-action="${action}" ${attrs} ${disabled?'disabled':''}>${label}</button>`;
const roman=n=>['I','II','III'][n-1];
/**
 * A gun's or fitting's mod slots, as a row of little gold sockets: one for each slot its condition gives it (worn one, sound
 * two, pristine three), a red stone set in each slot that holds a mod and the rest empty.
 */
export function slotPips(id,cls='item-slots'){
 const d=ITEMS[id];if(!d?.grade)return '';
 const n=d.work.length,title=`${GRADES[d.grade].name}: ${n} of ${d.grade} mod slot${d.grade>1?'s':''} used${n?` (${d.work.map(w=>WORK[w].name).join(', ')})`:''}`;
 return `<span class="${cls}" title="${esc(title)}" aria-label="${esc(title)}">${Array.from({length:d.grade},(_,i)=>`<i class="${i<n?'on':''}"></i>`).join('')}</span>`;
}
/** What a mod costs, in words: '250 gold, 2 salvaged iron'. */
const costText=(cost)=>Object.entries(cost).map(([k,n])=>k==='gold'?`${n} gold`:`${n} ${ITEMS[k].name.toLowerCase()}`).join(', ');
/**
 * Mara's workshop: the guns and fittings in the stash that she can work on, and for the one picked, each mod she could
 * do to it, what it does and what it costs, and why not where she can't (src/sim/workshop.js).
 */
function workshop(p,pick,pickIndex){
 const cells=p.inventory.layout?.stash||[],tier=progress(p.traders?.[SHIPWRIGHT],SHIPWRIGHT).tier;
 const pieces=cells.map((e,i)=>[entryId(e),i]).filter(([id])=>id&&['battery','equipment'].includes(ITEMS[id]?.kind)&&workOptions(id).length);
 if(!pieces.length)return '<p>Bring her a battery or a fitting: put it in the stash, and she will see what can be done with it.</p>';
 const [cur,at]=pieces.find(([id,i])=>id===pick&&(!Number.isInteger(pickIndex)||i===pickIndex))||pieces.find(([id])=>id===pick)||pieces[0];
 const list=pieces.map(([id,i])=>button(`${esc(ITEMS[id].name)} ${slotPips(id,'work-slots')}`,'workPick',`data-item="${id}" data-index="${i}" class="work-piece ${id===cur&&i===at?'active':''}"`)).join('');
 const d=ITEMS[cur],opts=workOptions(cur,{stash:p.inventory.stash,gold:p.gold,tier});
 const cards=opts.map(o=>`<article class="trader-offer work-offer ${o.why?'locked':''}"><div><small>TIER ${roman(o.tier)} · ${esc(costText(o.cost)).toUpperCase()}</small><h4>${esc(o.name)}</h4><p>${esc(o.desc)}</p>${button(o.why?esc(o.why):`Have it done · ${esc(costText(o.cost))}`,'workMod',`data-item="${cur}" data-work="${o.work}" data-index="${at}"`,!!o.why)}</div></article>`).join('');
 const n=d.work.length,free=d.grade-n;
 const has=`<p>${GRADES[d.grade].name}: ${d.grade} mod slot${d.grade>1?'s':''}. ${n?`Done already: ${d.work.map(w=>esc(WORK[w].name)).join(', ')}. `:''}${free?`Room for ${free} more.`:'She can do no more to it.'}</p>`;
 return `<p>Mara works on what is in your stash. How many mods a piece takes depends on its condition: one if it is worn, two if sound, three if pristine. None twice, and none taken off again. A modded piece is worth more, to you and to whoever sinks you.</p><div class="work-pieces">${list}</div><div class="work-piece-card"><img src="assets/inventory/${iconFor(cur)}.png" alt=""><div><h4>${esc(d.name)} ${slotPips(cur,'work-slots')}</h4>${has}</div></div><div class="trader-offers">${cards}</div>`;
}
export function traderMenu(p,id,section='stock',pick=null,pickIndex=null) {
 if(!TRADERS[id])return `<div class="trader-intro"><small>THE HIDEOUT EXCHANGE</small><h3>Five faces. Five ways forward.</h3><p>Trade recovered goods, outfit your vessel, and earn each merchant’s trust through deliveries.</p></div><div class="trader-directory">${Object.entries(TRADERS).map(([key,t])=>{const s=progress(p.traders?.[key],key);return `<button class="trader-door" data-action="trader" data-trader="${key}">${portrait(key)}<span><small>${esc(t.role)}</small><strong>${esc(t.name)}</strong><em>Tier ${roman(s.tier)} · ${s.rep} reputation</em></span></button>`;}).join('')}</div>`;
 const t=TRADERS[id],state=progress(p.traders?.[id],id),stash=p.inventory.stash;
 const contracts=t.deliveries.map((needs,i)=>{
  const done=state.completed.includes(`${id}_${i+1}`),ready=state.completed.length===i,have=Object.entries(needs).every(([item,n])=>(stash[item]||0)>=n);
  const cost=Object.entries(needs).reduce((sum,[item,n])=>sum+n*sellPrice(item,p.traders),0);
  return `<article class="trader-contract"><small>CONTRACT ${i+1} · ${done?'COMPLETED':ready?'AVAILABLE':'COMPLETE THE PREVIOUS DELIVERY'}</small><h4>${esc(t.tasks[i])}</h4><ul>${Object.entries(needs).map(([item,n])=>`<li>${esc(ITEMS[item].name)} <b>${Math.min(n,stash[item]||0)} / ${n}</b></li>`).join('')}</ul><p>Consumes these goods from your stash. Current sale value: <b>${cost} gold</b>.</p><p>Reward: <b>+${i?200:100} reputation</b> · Unlock tier ${roman(i+2)}</p>${button(done?'Delivered':`Deliver goods · unlock tier ${roman(i+2)}`,'deliver',`data-trader="${id}" data-contract="${id}_${i+1}"`,done||!ready||!have)}</article>`;
 }).join('');
 const stock=t.offers.map(o=>{const d=offerInfo(id,o),locked=state.tier<o.tier,full=id==='elias'&&p.fleet.count>=p.fleet.capacity;return `<article class="trader-offer ${locked?'locked':''}"><img src="assets/inventory/${id==='elias'?o.item+'-deck':iconFor(o.item)}.png" alt=""><div><small>TIER ${roman(o.tier)}${locked?' · '+TIERS[o.tier-1]+' REPUTATION':''}</small><h4>${esc(d.name)}</h4><p>${esc(d.description)}</p>${button(locked?`Locked · ${d.price} gold`:full?'Fleet full':`Buy · ${d.price} gold`,id==='elias'?'ship':'buy',`data-trader="${id}" data-item="${o.item}" aria-label="Buy ${esc(d.name)} from ${esc(t.name)}"`,locked||full||p.gold<d.price)}</div></article>`;}).join('');
 const sell=Object.entries(stash).filter(([item,n])=>n>0&&ownerOf(item)===id).map(([item,n])=>`<article class="trader-offer"><img src="assets/inventory/${iconFor(item)}.png" alt=""><div><h4>${esc(ITEMS[item].name)}</h4><p>${n} in stash · ${sellPrice(item,p.traders)} gold each</p>${button('Sell one','tradeSell',`data-item="${item}" data-trader="${id}"`)} ${n>1?button(`Sell all · ${n*sellPrice(item,p.traders)} gold`,'tradeSell',`data-item="${item}" data-trader="${id}" data-qty="${n}"`):''}</div></article>`).join('');
 return `<div class="trader-room"><aside>${button('&lt; All traders','trader','data-trader="" class="back"')}${portrait(id)}<small>${esc(t.role)}</small><h3>${esc(t.name)}</h3><blockquote>“${esc(t.greeting)}”</blockquote><div class="trader-standing"><b>Tier ${roman(state.tier)}</b><span>${state.rep} / ${state.tier===3?300:TIERS[state.tier]} reputation</span><progress value="${state.rep}" max="300"></progress><p>${state.tier===3?'Trusted partner · All stock unlocked':'Complete deliveries to unlock the next tier.'}</p></div>${id==='tom'?`<p>Recovered goods bonus: ${(state.tier-1)*10}%. Utility fittings sell back at half price.</p>`:''}${id==='nessa'?'<p>Crew fittings are roles and accommodations. New quarters may need the ship’s recrew service.</p>':''}${id==='elias'?`<p>${p.fleet.count} / ${p.fleet.capacity} owned vessels. Beginner berth separate. No selling or scrapping yet.</p>`:''}</aside><div class="trader-counter"><nav class="trader-sections" aria-label="${t.name} menu">${[['stock','Buy'],['sell','Sell'],['contracts','Deliveries'],...(id===SHIPWRIGHT?[['workshop','Workshop']]:[])].map(([key,label])=>button(label,'traderSection',`data-section="${key}" class="${section===key?'active':''}"`)).join('')}</nav>${section==='workshop'&&id===SHIPWRIGHT?workshop(p,pick,pickIndex):section==='contracts'?`<div class="trader-contracts">${contracts}</div>`:section==='sell'?`<p>Only goods stored in your stash can be sold here. Selling does not earn reputation.</p><div class="trader-offers">${sell||`<p>${id==='elias'?'Vessels cannot be sold or scrapped.':'No matching goods in your stash. Unload recovered cargo or visit another specialist.'}</p>`}</div>`:`<p>${id==='elias'?'Purchased vessels go to your fleet.':'Purchases go to your stash.'} Reputation is earned through deliveries.</p><div class="trader-offers">${stock}</div>`}</div></div>`;
}
