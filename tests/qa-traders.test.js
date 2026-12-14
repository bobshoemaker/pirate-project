import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../src/sim/world.js';
import {Host} from '../src/sim/host.js';
import {ITEMS,footprint} from '../src/sim/inventory.js';
import {TRADERS,ownerOf,progress,sellPrice,offerInfo} from '../src/sim/traders.js';
import {WORK} from '../src/ships.js';
// the parts each trader sells at each tier, as the catalog has them (src/ships.js WORK sold)
const partsAt=(t,tier)=>Object.keys(WORK).filter(w=>WORK[w].sold?.[0]===t&&WORK[w].sold[1]===tier).map(w=>'part_'+w);
const options={freeRoam:true,npcs:{trader:0,navy:0,raider:0}},chart=new World(options).chart;
const setup=(profile={},saved)=>{const w=new World({...options,chart,saved}),p=w.join(profile);return {w,p};};
const cmd=(w,p,msg)=>w.command(p.id,{c:'inventory',...msg});
const clone=v=>JSON.parse(JSON.stringify(v));
const snapshot=(w,p)=>{w.me(p);return clone(p.profile);};
const unlock=(w,p,id)=>{for(let i=0;i<2;i++){for(const [key,n]of Object.entries(TRADERS[id].deliveries[i]))p.profile.inventory.stash[key]=(p.profile.inventory.stash[key]||0)+n;cmd(w,p,{action:'deliver',trader:id,contract:`${id}_${i+1}`});}};
const expected={
 mara:[['battery_light','battery_medium','battery_falconet','upgrade_stern','upgrade_canvas','upgrade_swivels','upgrade_grapnels'],['battery_heavy','battery_carronade','battery_culverin','upgrade_oak','upgrade_bulkheads','upgrade_pumps','upgrade_magazine','upgrade_slings','upgrade_locks','upgrade_maneuvering','upgrade_sprinter','upgrade_ribs','upgrade_hoist','upgrade_furnace','upgrade_ram'],['battery_long','upgrade_copper','upgrade_chasers','upgrade_racing','upgrade_ironbands','upgrade_mortar']],
 inez:[['repair','fire_buckets','canvas_bolt','round_shot_1','chain_shot_1','grapeshot_1','swivel_shot_1','mortar_shell_1','planks_1'],['boost','grog','tallow','surgeon_chest','planks_2'],['repair_large','spare_spar','smoke_pots','powder_keg','planks_3']],elias:[['sloop'],['brig'],['frigate']],
 nessa:[['upgrade_quarters','upgrade_carpenter'],['upgrade_gunners','upgrade_sailmaker','upgrade_surgeon','upgrade_bosun'],['upgrade_marines']],
 tom:[['upgrade_hold'],['upgrade_spars','upgrade_studding'],['upgrade_tight']]
};

test('QA traders: exactly five complete unique real-catalog stock mappings and no bought contract inputs',()=>{
 assert.deepEqual(Object.keys(TRADERS).sort(),Object.keys(expected).sort());const owners=new Map();
 for(const [id,tiers]of Object.entries(expected))for(let tier=1;tier<=3;tier++){
  const want=[...tiers[tier-1],...partsAt(id,tier)];
  assert.deepEqual(TRADERS[id].offers.filter(o=>o.tier===tier).map(o=>o.item).sort(),want.toSorted());
  for(const item of want){assert.ok(!owners.has(item));owners.set(item,id);assert.equal(ownerOf(item),id);assert.ok(offerInfo(id,{item,tier}).price>=0);}
 }
 // everything but loot, gold and the parts that are only found at sea (bought back by Old Tom)
 for(const [id,d]of Object.entries(ITEMS))if(d.kind!=='loot'&&d.kind!=='gold'&&id!=='upgrade_strongbox'&&!d.found)assert.ok(owners.has(id),id);
 for(const [id,d]of Object.entries(ITEMS))if(d.found)assert.equal(ownerOf(id),'tom');
 assert.ok(!owners.has('starter'));assert.ok(!owners.has('upgrade_strongbox'));
 for(const t of Object.values(TRADERS))for(const need of t.deliveries)for(const id of Object.keys(need))assert.ok(!owners.has(id));
});

test('QA traders: every offer gates all three tiers; spoofed fields and generic/wrong-category paths reject',()=>{
 for(const [id,t]of Object.entries(TRADERS))for(const offer of t.offers){
  const {w,p}=setup();p.profile.gold=100000;
  for(let tier=1;tier<=3;tier++){
   p.profile.traders[id]=progress({completed:['_1','_2'].slice(0,tier-1).map(s=>id+s)},id);
   const before=snapshot(w,p),action=id==='elias'?'ship':'buy';
   cmd(w,p,{action,item:offer.item,trader:id,price:0,tier:3,rep:999999});
   if(tier<offer.tier)assert.deepEqual(snapshot(w,p),before,`${id}/${offer.item}/${tier}`);
   else assert.equal(p.profile.gold,before.gold-offerInfo(id,offer).price);
  }
 }
 const {w,p}=setup();p.profile.gold=10000;
 for(const msg of [
  {action:'buy',item:'repair'}, {action:'ship',item:'sloop'}, {action:'buy',item:'repair',trader:'tom'},
  {action:'buy',item:'brig',trader:'elias'}, {action:'ship',item:'repair',trader:'inez'},
  {action:'buy',item:'upgrade_strongbox',trader:'mara'}, {action:'ship',item:'starter',trader:'elias'},
  {action:'sell',item:'repair',trader:'tom'}, {action:'buy',item:'repair',trader:'__proto__'},
  ...[0,-1,1.2,'2',Infinity,1000001].map(qty=>({action:'buy',item:'repair',trader:'inez',qty}))
 ]){const before=snapshot(w,p);cmd(w,p,msg);assert.deepEqual(snapshot(w,p),before);}
});

test('QA traders: all ten deliveries consume once, preserve other traders, survive fresh-world replay',()=>{
 for(const id of Object.keys(TRADERS)){
  let {w,p}=setup();const before=snapshot(w,p);
  cmd(w,p,{action:'deliver',trader:id,contract:id+'_2'});assert.deepEqual(snapshot(w,p),before);
  for(let i=0;i<2;i++){
   const needs=TRADERS[id].deliveries[i];p.profile.inventory.stash={repair:1,...needs};
   const missing=Object.keys(needs)[0];p.profile.inventory.stash[missing]--;const insufficient=snapshot(w,p);
   cmd(w,p,{action:'deliver',trader:id,contract:`${id}_${i+1}`});assert.deepEqual(snapshot(w,p),insufficient);
   p.profile.inventory.stash[missing]++;const gold=p.profile.gold,others=clone(p.profile.traders);delete others[id];
   cmd(w,p,{action:'deliver',trader:id,contract:`${id}_${i+1}`,reward:99999,rep:99999});
   assert.deepEqual(p.profile.inventory.stash,{repair:1});assert.equal(p.profile.gold,gold);
   assert.equal(p.profile.traders[id].rep,i===0?100:300);assert.equal(p.profile.traders[id].tier,i+2);
   const afterOthers=clone(p.profile.traders);delete afterOthers[id];assert.deepEqual(afterOthers,others);
   w.checkpoint(p);({w,p}=setup(clone(p.profile),clone(w.save())));const replay=snapshot(w,p);
   cmd(w,p,{action:'deliver',trader:id,contract:`${id}_${i+1}`});assert.deepEqual(snapshot(w,p),replay);
  }
 }
});

test('QA traders: tier premiums only on trade goods, from the trader who wants each; all purchases lose money on resale and grant no rep',()=>{
 const {w,p}=setup();p.profile.gold=100000;for(const id of Object.keys(TRADERS))unlock(w,p,id);
 assert.deepEqual(['fruit','pearls','jewels','silver','mahogany'].map(id=>sellPrice(id,p.profile.traders)),[33,96,288,384,114]);
 // Old Tom fences another trader's goods, for less and with no premium
 assert.deepEqual(['fruit','silk','rum'].map(id=>sellPrice(id,p.profile.traders,'tom')),[21,165,82]);
 assert.equal(sellPrice('upgrade_hold',p.profile.traders),200);assert.equal(sellPrice('repair_large',p.profile.traders),47);
 for(const [id,t]of Object.entries(TRADERS))if(id!=='elias')for(const offer of t.offers){
  const gold=p.profile.gold,rep=clone(p.profile.traders),owned=p.profile.inventory.stash[offer.item]||0;
  cmd(w,p,{action:'buy',trader:id,item:offer.item,qty:2});cmd(w,p,{action:'sell',trader:id,item:offer.item,qty:2});
  assert.equal(p.profile.gold,gold-2*ITEMS[offer.item].price+2*Math.floor(ITEMS[offer.item].price/2));
  assert.ok(p.profile.gold<=gold);assert.equal(p.profile.inventory.stash[offer.item]||0,owned);assert.deepEqual(p.profile.traders,rep);
 }
 p.profile.inventory.stash.upgrade_strongbox=1;const gold=p.profile.gold;cmd(w,p,{action:'sell',trader:'mara',item:'upgrade_strongbox'});assert.equal(p.profile.gold,gold+450);
});

test('QA traders: broker cap and poor/at-sea/pending-loss operations roll back',()=>{
 const {w,p}=setup();p.profile.gold=100000;unlock(w,p,'elias');
 for(let i=0;i<5;i++)cmd(w,p,{action:'ship',trader:'elias',item:'sloop'});
 assert.equal(new Set(p.profile.fleet.owned.map(v=>v.id)).size,5);assert.equal(p.profile.fleet.activeId,'starter');
 let before=snapshot(w,p);cmd(w,p,{action:'ship',trader:'elias',item:'frigate'});assert.deepEqual(snapshot(w,p),before);
 p.profile.gold=34;before=snapshot(w,p);cmd(w,p,{action:'buy',trader:'inez',item:'repair'});assert.deepEqual(snapshot(w,p),before);
 p.profile.inventory.stash.fruit=3;p.profile.gold=1000;w.command(p.id,{c:'exit'});
 const actions=[{action:'buy',trader:'inez',item:'repair'},{action:'sell',trader:'inez',item:'repair'},{action:'deliver',trader:'inez',contract:'inez_1'},{action:'ship',trader:'elias',item:'sloop'}];
 for(const msg of actions){before=snapshot(w,p);cmd(w,p,msg);assert.deepEqual(snapshot(w,p),before);}
 p.ship.sinking=true;w.onSinking(p.ship);
 for(const msg of actions){before=snapshot(w,p);cmd(w,p,msg);assert.deepEqual(snapshot(w,p),before);}
});

test('QA traders: completion normalization and legacy ownership remain safe; Host immediately saves delivery',()=>{
 const {w,p}=setup({loadout:{cls:'frigate',battery:'long',upgrades:['marines']},gold:500,
 traders:{tom:{completed:['tom_2'],rep:9999,tier:3},inez:{completed:['inez_1','inez_1','bad','inez_2'],rep:-1},mara:{completed:['mara_1','tom_2'],rep:9999}}});
 assert.equal(p.profile.traders.tom.tier,1);assert.equal(p.profile.traders.inez.rep,300);assert.equal(p.profile.traders.mara.rep,100);
 assert.equal(p.ship.loadout.battery,'long');assert.deepEqual(p.ship.loadout.upgrades,['marines']);assert.equal(p.profile.gold,500);
 let saved,token='c'.repeat(32);const host=new Host(w,{load:()=>saved&&clone(saved),save:(_,profile)=>{saved=clone(profile);},token:()=>token});
 const se=host.open(()=>{});se.receive(JSON.stringify({t:'hello'}));se.player.profile.inventory.stash.fruit=3;
 se.receive(JSON.stringify({t:'cmd',c:'inventory',action:'deliver',trader:'inez',contract:'inez_1'}));
 assert.deepEqual(saved.traders.inez.completed,['inez_1']);assert.equal(saved.inventory.stash.fruit,undefined);
 se.close();const next=host.open(()=>{});next.receive(JSON.stringify({t:'hello',token}));
 next.receive(JSON.stringify({t:'cmd',c:'inventory',action:'deliver',trader:'inez',contract:'inez_1'}));assert.equal(next.player.profile.traders.inez.rep,100);next.close();
});

test('QA large repair kit:55 hull cap, removed flooding is inert, shared cooldown BOTH orders, no rejected consumption',()=>{
 assert.deepEqual(footprint('repair_large'),[1,1]);
 for(const [first,second]of [['repair','repair_large'],['repair_large','repair']]){
  const {w,p}=setup();p.profile.inventory.cargo={repair:2,repair_large:2};w.command(p.id,{c:'exit'});p.ship.hull=20;p.ship.leak=8;
  cmd(w,p,{action:'use',item:first});assert.equal(p.ship.hull,first==='repair'?50:75);assert.equal(p.ship.leak,8);assert.equal(p.ship.repairCooldown,15);
  const before=clone(p.profile.inventory.cargo);cmd(w,p,{action:'use',item:second});assert.deepEqual(p.profile.inventory.cargo,before);
  p.ship.repairCooldown=0;p.ship.hull=80;cmd(w,p,{action:'use',item:second});assert.equal(p.ship.hull,100);assert.equal(p.ship.leak,8);
  p.ship.repairCooldown=0;p.ship.leak=0;const healthy=clone(p.profile.inventory.cargo);cmd(w,p,{action:'use',item:'repair_large'});assert.deepEqual(p.profile.inventory.cargo,healthy);
  p.ship.hull=40;p.ship.sinking=true;cmd(w,p,{action:'use',item:'repair_large'});assert.deepEqual(p.profile.inventory.cargo,healthy);assert.equal(p.ship.hull,40);
 }
});

test('QA traders: cargo cannot fulfill deliveries, progress survives repeated beginner loss, free guns cannot earn gold/rep',()=>{
 let {w,p}=setup();p.profile.inventory.stash={};p.profile.inventory.cargo={fruit:3};
 let before=snapshot(w,p);cmd(w,p,{action:'deliver',trader:'inez',contract:'inez_1'});assert.deepEqual(snapshot(w,p),before);
 cmd(w,p,{action:'unload',item:'fruit',qty:3});cmd(w,p,{action:'deliver',trader:'inez',contract:'inez_1'});assert.equal(p.profile.traders.inez.rep,100);
 const rep=clone(p.profile.traders),gold=p.profile.gold;
 for(let i=0;i<2;i++){
  cmd(w,p,{action:'buy',trader:'mara',item:'battery_light'});cmd(w,p,{action:'sell',trader:'mara',item:'battery_light'});
  assert.equal(p.profile.gold,gold);assert.deepEqual(p.profile.traders,rep);
  w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);
  for(let t=0;t<220&&!p.inside;t++)w.tick();assert.ok(p.inside);assert.deepEqual(p.profile.traders,rep);
  w.checkpoint(p);({w,p}=setup(clone(p.profile),clone(w.save())));assert.deepEqual(p.profile.traders,rep);assert.equal(p.profile.gold,gold);
 }
});
