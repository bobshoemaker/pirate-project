import {ownerOf, progress} from '../src/sim/traders.js';
import { searchAndTake, emptyHold } from './loot-helper.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../src/sim/world.js';
import {raidLoot, occupiedSlots, ITEMS} from '../src/sim/inventory.js';
const options={freeRoam:true,npcs:{trader:0,navy:0,raider:0}};
// PC-001 packing examples use an owned 12-cell sloop, not the new 8-cell beginner.
const legacySloop=()=>({loadout:{cls:'sloop',battery:'light',upgrades:[]}});
const beginner=()=>({loadout:{cls:'starter',battery:'light',upgrades:[]}});      // a hold of twelve cells
// PC-001 tests retain baseline tier-I Tom prices and identify the actual buyback owner.
const command=(w,p,action,item,extra={})=>w.command(p.id,{c:'inventory',action,item,trader:ownerOf(item),...extra});
function crate(w,p,source,roll){const id=w.nextCrate++;w.crates.set(id,{id,x:p.ship.x,y:p.ship.y,value:50,t0:w.t,source,items:raidLoot(source,roll)});searchAndTake(w,p,id);return id;}
test('QA PC-001: partial carpenter source survives JSON serialization into a NEW World, then extracts once',()=>{
  const w=new World(options),p=emptyHold(w.join(beginner()));
  command(w,p,'load','repair',{qty:2});command(w,p,'load','boost');w.command(p.id,{c:'exit'});
  crate(w,p,'Wreck',.16);assert.equal(occupiedSlots(p.profile.inventory.cargo),8);
  const id=crate(w,p,'Wreck',.16);assert.equal(occupiedSlots(p.profile.inventory.cargo),11);
  assert.deepEqual(w.crates.get(id).items,{upgrade_carpenter:1});w.checkpoint(p);
  const saved=JSON.parse(JSON.stringify(p.profile)),worldSaved=JSON.parse(JSON.stringify(w.save()));
  const fresh=new World({...options,chart:w.chart,saved:worldSaved}),q=fresh.join(saved);
  assert.deepEqual(q.profile.inventory.cargo,{repair:4,boost:1,fruit:2,upgrade_carpenter:1});
  assert.deepEqual(fresh.crates.get(id).items,{upgrade_carpenter:1});
  searchAndTake(fresh,q,id);assert.deepEqual(fresh.crates.get(id).items,{upgrade_carpenter:1});
  fresh.tick();fresh.command(q.id,{c:'enter'});assert.ok(q.inside);
  command(fresh,q,'unload','upgrade_carpenter');const gold=q.profile.gold;
  command(fresh,q,'sell','upgrade_carpenter');command(fresh,q,'sell','upgrade_carpenter');assert.equal(q.profile.gold,gold+300);
});
test('QA PC-001: newly sourced canvas and hold apply real fitted stats and are lost on sinking',()=>{
  const w=new World(options),p=emptyHold(w.join(beginner()));w.command(p.id,{c:'exit'});
  crate(w,p,'Merchant ship',.16);crate(w,p,'Wreck',.26);
  assert.equal(p.profile.inventory.cargo.upgrade_canvas,1);assert.equal(p.profile.inventory.cargo.upgrade_hold,1);
  w.command(p.id,{c:'enter'});assert.ok(p.inside);const baseSpeed=p.ship.maxSpeed;
  command(w,p,'equip','upgrade_canvas',{source:'cargo',slot:'rig',index:0});
  command(w,p,'equip','upgrade_hold',{source:'cargo',slot:'hold',index:0});
  assert.equal(p.ship.stats.rigDamage,.7);assert.ok(p.ship.maxSpeed<baseSpeed);assert.equal(p.ship.holdMax,18);
  assert.equal(p.profile.inventory.cargo.upgrade_canvas,undefined);assert.equal(p.profile.inventory.cargo.upgrade_hold,undefined);
  const stash=structuredClone(p.profile.inventory.stash);w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);
  for(let i=0;i<215;i++)w.tick();assert.ok(p.inside);assert.equal(p.ship.cls,'starter');assert.equal(p.ship.holdMax,12);
  assert.deepEqual(p.ship.loadout.upgrades,[]);assert.deepEqual(p.profile.inventory.stash,stash);
  assert.equal(ITEMS.jewels.price,240);assert.equal(ITEMS.pearls.price,80);
});
