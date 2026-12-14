import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { ITEMS } from '../src/sim/inventory.js';
import { TRADERS, ownerOf, progress, offerInfo, sellPrice } from '../src/sim/traders.js';
import { traderMenu } from '../src/client/traders.js';
const setup=profile=>{const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=w.join(profile||{});const cmd=(action,item,trader,extra={})=>w.command(p.id,{c:'inventory',action,item,trader,...extra});return {w,p,cmd};};
const state=p=>JSON.stringify({gold:p.profile.gold,stash:p.profile.inventory.stash,traders:p.profile.traders,fleet:p.profile.fleet});

test('PC003 complete unique catalog, fixed prices, no purchased delivery goods or positive arbitrage',()=>{
 const seen=new Set();
 for(const [id,t] of Object.entries(TRADERS))for(const o of t.offers){assert.ok(!seen.has(o.item));seen.add(o.item);assert.equal(ownerOf(o.item),id);assert.ok(o.tier>=1&&o.tier<=3);const info=offerInfo(id,o);assert.ok(info.price>=0);if(id!=='elias')for(let n=0;n<3;n++)assert.ok(sellPrice(o.item,{tom:progress({completed:['tom_1','tom_2'].slice(0,n)},'tom')})<=info.price);}
 assert.deepEqual([...seen].sort(),[...Object.keys(ITEMS).filter(id=>ITEMS[id].kind!=='loot'&&ITEMS[id].kind!=='gold'&&id!=='upgrade_strongbox'&&!ITEMS[id].found),'sloop','brig','frigate'].sort());
 for(const t of Object.values(TRADERS))for(const needs of t.deliveries)for(const id of Object.keys(needs))assert.ok(!seen.has(id));
});
test('PC003 gates are authoritative: wrong/missing trader, locked stock, quantities, wrong home, raid, sinking',()=>{
 const {w,p,cmd}=setup({gold:50000});
 for(const [action,id,trader,extra] of [['buy','repair',undefined],['buy','repair','tom'],['buy','repair_large','inez'],['ship','frigate','elias'],['buy','sloop','elias'],['ship','repair','inez'],['buy','repair','inez',{qty:0}],['buy','repair','inez',{qty:1.5}],['buy','repair','inez',{qty:'1'}]]){const old=state(p);cmd(action,id,trader,extra);assert.equal(state(p),old);}
 const base=p.atBase;p.atBase=-1;let old=state(p);cmd('buy','repair','inez');assert.equal(state(p),old);p.atBase=base;
 w.command(p.id,{c:'exit'});old=state(p);cmd('buy','repair','inez');assert.equal(state(p),old);
 p.inside=true;p.ship.sinking=true;old=state(p);cmd('buy','repair','inez');assert.equal(state(p),old);
});
test('PC003 deliveries consume once, reject partial/out-of-order, persist independent progression',()=>{
 const {w,p,cmd}=setup({gold:200});p.profile.inventory.stash.fruit=2;
 for(const contract of ['inez_1','inez_2','tom_1','bad']){const old=state(p);cmd('deliver',null,'inez',{contract});assert.equal(state(p),old);}
 p.profile.inventory.stash.fruit=9;p.profile.inventory.stash.pearls=2;
 cmd('deliver',null,'inez',{contract:'inez_1'});assert.equal(p.profile.inventory.stash.fruit,6);assert.equal(p.profile.traders.inez.rep,100);assert.equal(p.profile.traders.mara.rep,0);
 let old=state(p);cmd('deliver',null,'inez',{contract:'inez_1'});assert.equal(state(p),old);
 cmd('deliver',null,'inez',{contract:'inez_2'});assert.equal(p.profile.traders.inez.tier,3);assert.equal(p.profile.inventory.stash.fruit,undefined);assert.equal(p.profile.gold,200);
 w.checkpoint(p);const {p:q,cmd:c}=setup(JSON.parse(JSON.stringify(p.profile)));old=state(q);c('deliver',null,'inez',{contract:'inez_2'});assert.equal(state(q),old);c('buy','repair_large','inez');assert.equal(q.profile.gold,105);assert.equal(q.profile.inventory.stash.repair_large,1);assert.equal(q.profile.traders.inez.rep,300);
});
test('PC003 all trader tiers unlock real stock without bypassing fleet capacity',()=>{
 for(const [id,t] of Object.entries(TRADERS)){
  const {p,cmd}=setup({gold:100000});for(let i=0;i<3;i++){
   for(const offer of t.offers.filter(o=>o.tier===i+1)){const before=p.profile.gold;cmd(id==='elias'?'ship':'buy',offer.item,id);assert.equal(p.profile.gold,before-offerInfo(id,offer).price);}
   if(i<2){Object.assign(p.profile.inventory.stash,t.deliveries[i]);cmd('deliver',null,id,{contract:`${id}_${i+1}`});assert.equal(p.profile.traders[id].tier,i+2);}
  }
 }
 const {p,cmd}=setup({gold:50000});for(let i=0;i<5;i++)cmd('ship','sloop','elias');const old=state(p);cmd('ship','sloop','elias');assert.equal(state(p),old);assert.equal(p.profile.fleet.activeId,'starter');assert.equal(new Set(p.profile.fleet.owned.map(v=>v.id)).size,5);
});
test('PC003 recovered loot premium and rendered contract cost follow the tier of the trader who wants each good',()=>{
 const {w,p,cmd}=setup();p.profile.traders.tom=progress({completed:['tom_1']},'tom');p.profile.inventory.stash.jewels=1;
 cmd('sell','jewels','tom');assert.equal(p.profile.gold,464);assert.equal(sellPrice('repair',p.profile.traders),17);
 const view=w.me(p);assert.match(traderMenu(view,'tom','contracts'),/696 gold/);assert.match(traderMenu(view,'inez','contracts'),/84 gold/);
 p.profile.traders.inez=progress({completed:['inez_1']},'inez');assert.match(traderMenu(w.me(p),'inez','contracts'),/90 gold/);
 assert.equal(sellPrice('jewels',{tom:{completed:['tom_1','tom_2']}}),288);
});
test('PC003 large repair heals55, caps100, shares cooldown in both orders, no-op conserves kits',()=>{
 const {p,cmd}=setup();p.profile.inventory.cargo={repair:3,repair_large:3};p.ship.hull=10;p.ship.leak=8;
 cmd('use','repair_large');assert.equal(p.ship.hull,65);assert.equal(p.ship.leak,8);assert.equal(p.ship.repairCooldown,15);
 cmd('use','repair');assert.equal(p.profile.inventory.cargo.repair,3);
 p.ship.repairCooldown=0;cmd('use','repair');assert.equal(p.ship.hull,95);assert.equal(p.ship.leak,8);
 cmd('use','repair_large');assert.equal(p.profile.inventory.cargo.repair_large,2);
 p.ship.repairCooldown=0;cmd('use','repair_large');assert.equal(p.ship.hull,100);assert.equal(p.ship.leak,8);
 p.ship.repairCooldown=0;p.ship.leak=0;cmd('use','repair_large');assert.equal(p.profile.inventory.cargo.repair_large,1);
});
test('PC003 migration keeps existing equipment usable and normalizes completion prefix',()=>{
 const {p,cmd}=setup({gold:1000,loadout:{cls:'sloop',battery:'long',upgrades:[]},traders:{mara:{rep:999,tier:3,completed:['mara_2']}}});assert.equal(p.ship.loadout.battery,'long');assert.equal(p.profile.traders.mara.tier,1);p.profile.inventory.stash.upgrade_copper=1;
 cmd('equip','upgrade_copper',undefined,{source:'stash',slot:'hull',index:0});assert.deepEqual(p.ship.loadout.upgrades,['copper']);
});
