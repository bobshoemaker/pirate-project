import test from 'node:test';
import assert from 'node:assert/strict';
import { ITEMS, LOOT_TABLES, raidLoot, footprint, iconFor, cargoWeight, canPack } from '../src/sim/inventory.js';
import { TRADERS, sellPrice, ownerOf } from '../src/sim/traders.js';
import { World } from '../src/sim/world.js';
import { existsSync } from 'node:fs';
const additions=['battery_falconet','battery_culverin','upgrade_maneuvering','upgrade_sprinter','upgrade_racing','upgrade_ribs','upgrade_ironbands'];
test('PC007 all new fittings have a source, a trader, readable ammo and finite cargo',()=>{
  const sourced=new Set(Object.values(LOOT_TABLES).flatMap(t=>t.bonus.map(([id])=>id)));
  for(const id of additions){
    assert.ok(sourced.has(id),id);assert.equal(ownerOf(id),'mara');
    assert.equal(TRADERS.mara.offers.filter(o=>o.item===id).length,1);
    assert.ok(sellPrice(id)<ITEMS[id].price);assert.ok(cargoWeight({[id]:1})>0);
    assert.ok(canPack({[id]:1},8));assert.ok(existsSync(new URL(`../assets/inventory/${iconFor(id)}.png`,import.meta.url)),id);
    if(id.startsWith('battery'))assert.match(ITEMS[id].description,/Ammo: round shot/);
  }
  assert.deepEqual(footprint('battery_culverin'),[3,2]);assert.deepEqual(footprint('silk~'),[1,3]);
  // each trade good has the one trader who wants it (src/sim/traders.js GOOD_BUYERS)
  for(const [id,who] of [['spices','inez'],['silk','elias'],['iron','mara']])assert.equal(ownerOf(id),who);
});
test('PC007 trader gates purchase only; recovered specialized gear equips and sells without rep bypass',()=>{
  const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=w.join({gold:5000});
  const cmd=(action,item,extra={})=>w.command(p.id,{c:'inventory',action,item,trader:'mara',...extra});
  cmd('buy','upgrade_racing');assert.equal(p.profile.gold,5000);assert.equal(p.profile.inventory.stash.upgrade_racing,undefined);
  p.profile.inventory.stash.upgrade_racing=1;
  cmd('equip','upgrade_racing',{source:'stash',slot:'rig',index:0});assert.ok(p.ship.loadout.upgrades.includes('racing'));
  cmd('unequip','upgrade_racing',{destination:'stash'});cmd('sell','upgrade_racing');assert.equal(p.profile.gold,5500);
  cmd('buy','battery_falconet');assert.equal(p.profile.gold,5340);cmd('sell','battery_falconet');assert.equal(p.profile.gold,5420);
  assert.equal(p.profile.traders.mara.tier,1);
});
test('PC007 loot rolls cannot produce unknown items or extra bonuses at edge inputs',()=>{
  for(const source of Object.keys(LOOT_TABLES))for(const roll of [-1,0,1,Infinity,NaN,.999999]){
    const bag=raidLoot(source,roll),t=LOOT_TABLES[source];
    assert.equal(Object.values(bag).reduce((s,n)=>s+n,0),Object.values(t.base).reduce((s,n)=>s+n,0)+1);
    for(const [id,n]of Object.entries(bag)){assert.ok(ITEMS[id]);assert.ok(Number.isSafeInteger(n)&&n>0);}
  }
});
