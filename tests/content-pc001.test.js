import { ownerOf, progress } from '../src/sim/traders.js';
import { searchAndTake, emptyHold } from './loot-helper.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { ITEMS, LOOT_TABLES, lootChoices, raidLoot, occupiedSlots, cellsFor, canPack } from '../src/sim/inventory.js';

const sale = bag => Object.entries(bag).reduce((sum,[id,n]) => {
  assert.ok(ITEMS[id], `known loot ${id}`);
  return sum+n*(ITEMS[id].kind==='loot' ? ITEMS[id].price : Math.floor(ITEMS[id].price/2));
},0);
const setup = (cls='sloop') => {
  const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}), p=emptyHold(w.join({loadout:{cls,battery:'light',upgrades:[]}}));
  const cmd=(action,item,extra={})=>w.command(p.id,{c:'inventory',action,item,trader:action==='ship'?'elias':ownerOf(item),...extra});
  return {w,p,cmd};
};

// PC-007 replaces PC-001's probabilities; storage, ownership and loss contracts below remain.
test('PC-007 weighted branches preserve contents and basics-first pickup order',()=>{
  for (const [source,table] of Object.entries(LOOT_TABLES)) {
    let start=0;
    for (const [id,chance] of table.bonus) {
      // a pool ('parts') gives its first choice at the start of its band and its last at the end
      const choices=lootChoices(source,id);
      for (const [roll,got] of [[(start+.00001)/100,choices[0]],[(start+chance-.00001)/100,choices.at(-1)]]) {
        const expected={...table.base,[got]:(table.base[got]||0)+1}, actual=raidLoot(source,roll);
        assert.deepEqual(actual,expected,`${source} ${roll}`);
        assert.deepEqual(Object.keys(actual),Object.keys(expected));
        // Culverins and jewelry need a larger hold even when their summed area is below 12.
        assert.ok(canPack(actual,24));
      }
      start+=chance;
    }
    assert.equal(start,100);
  }
  assert.deepEqual(raidLoot('Other wreck',.9),raidLoot('Wreck',.9));
});

// The budgets PC-007 set for each source: what is found may change as equipment is added, but its worth stays near these
test('PC-007 generated average value and area stay near source reward budgets',()=>{
  for(const [source,value,cells] of [['Merchant ship',296.63,7.14],['Pirate ship',511.1,8.16],['Wreck',252.6,5.28]]) {
    let v=0,c=0;
    for(let i=0;i<100;i++){const bag=raidLoot(source,(i+.5)/100);v+=sale(bag);c+=occupiedSlots(bag);}
    assert.ok(Math.abs(v/100/value-1)<0.03,`${source} value ${(v/100).toFixed(2)} against ${value}`);
    assert.ok(Math.abs(c/100/cells-1)<0.07,`${source} cells ${(c/100).toFixed(2)} against ${cells}`);
  }
});

test('every gun battery, fitting and part can be found at sea, bar the free light guns',()=>{
  const sourced=new Set(Object.entries(LOOT_TABLES).flatMap(([s,t])=>t.bonus.flatMap(([id])=>lootChoices(s,id))));
  for(const [id,d] of Object.entries(ITEMS))if(['battery','equipment','part'].includes(d.kind)&&id!=='battery_light')assert.ok(sourced.has(id),id);
});

test('PC-001 existing jewelry stock reprices and fitting round trips lose gold',()=>{
  const {p,cmd}=setup();p.profile.gold=5000;
  p.profile.inventory.stash.jewels=1;p.profile.inventory.stash.pearls=1;
  cmd('sell','jewels');cmd('sell','pearls');assert.equal(p.profile.gold,5320);
  for(const [id,buy,sell] of [['upgrade_carpenter',600,300],['upgrade_canvas',500,250],['upgrade_hold',400,200]]){
    const before=p.profile.gold;cmd('buy',id);assert.equal(p.profile.gold,before-buy);
    cmd('sell',id);assert.equal(p.profile.gold,before-buy+sell);
  }
  const gold=p.profile.gold;cmd('buy','jewels');assert.equal(p.profile.gold,gold);
});

test('PC-001 partial World search keeps vertical carpenter and source remainder across reconnect',()=>{
  // on the beginner's boat, whose hold is twelve cells: .##. / #### / #### / .##.
  const {w,p,cmd}=setup('starter');cmd('load','repair',{qty:2});cmd('load','boost');w.command(p.id,{c:'exit'});
  const search=()=>{
    const id=w.nextCrate++;
    w.crates.set(id,{id,x:p.ship.x,y:p.ship.y,value:0,t0:w.t,source:'Wreck',items:raidLoot('Wreck',.12)});
    searchAndTake(w,p,id);return id;
  };
  const first=search();assert.equal(w.crates.has(first),false);assert.equal(occupiedSlots(p.profile.inventory.cargo),8);
  const second=search();assert.equal(occupiedSlots(p.profile.inventory.cargo),11);
  assert.deepEqual(w.crates.get(second).items,{upgrade_carpenter:1});
  w.checkpoint(p);
  const inv=p.profile.inventory, anchor=inv.layout.cargo.indexOf('upgrade_carpenter');
  assert.deepEqual(cellsFor('upgrade_carpenter',anchor,'cargo',12,p.ship),[anchor,anchor+4]);      // in her own hold's plan, four across
  assert.equal(canPack({...inv.cargo,upgrade_carpenter:2},12,p.ship),false);
  const saved=structuredClone(p.profile);w.leave(p.id);const q=w.join(saved);
  assert.deepEqual(q.profile.inventory.cargo,{repair:4,boost:1,fruit:2,upgrade_carpenter:1});
  assert.deepEqual(w.crates.get(second).items,{upgrade_carpenter:1});
  searchAndTake(w,q,second);assert.equal(q.profile.inventory.cargo.upgrade_carpenter,1);
  assert.deepEqual(w.crates.get(second).items,{upgrade_carpenter:1});
  w.tick(); // Recompute home proximity after reconnect before requesting extraction.
  w.command(q.id,{c:'enter'});assert.equal(q.inside,true);
  w.command(q.id,{c:'inventory',action:'unload',item:'upgrade_carpenter'});
  assert.equal(q.profile.inventory.stash.upgrade_carpenter,1);
});

test('PC-001 recovered carpenter fits from the hold at sea, at the correct station; deployed fitting is lost',()=>{
  const {w,p}=setup();w.command(p.id,{c:'exit'});
  const id=w.nextCrate++;w.crates.set(id,{id,x:p.ship.x,y:p.ship.y,value:0,t0:w.t,source:'Wreck',items:raidLoot('Wreck',.12)});
  searchAndTake(w,p,id);
  const equip=slot=>w.command(p.id,{c:'inventory',action:'equip',item:'upgrade_carpenter',source:'cargo',slot,index:0});
  equip('rig');assert.deepEqual(p.ship.loadout.upgrades,[]);assert.equal(p.profile.inventory.cargo.upgrade_carpenter,1);
  equip('crew');assert.deepEqual(p.ship.loadout.upgrades,['carpenter']);assert.equal(p.profile.inventory.cargo.upgrade_carpenter,undefined);
  w.command(p.id,{c:'enter'});assert.equal(p.inside,true);
  const stash=structuredClone(p.profile.inventory.stash);
  w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);
  for(let i=0;i<220;i++)w.tick();
  assert.equal(p.inside,true);assert.deepEqual(p.ship.loadout.upgrades,[]);
  assert.deepEqual(p.profile.inventory.stash,stash);assert.deepEqual(p.profile.inventory.cargo,{});
});
