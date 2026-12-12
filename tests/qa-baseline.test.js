import {ownerOf, progress} from '../src/sim/traders.js';
import { searchAndTake } from './loot-helper.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../src/sim/world.js';
import {Host} from '../src/sim/host.js';
import {ITEMS, cellsFor, syncLayout, weight} from '../src/sim/inventory.js';
const w = new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}});
// Legacy sloop fixture preserves the original 12-cell packing contract.
const legacySloop=()=>({loadout:{cls:'sloop',battery:'light',upgrades:[]}});
// These are pre-trader regressions: explicitly unlock purchase owners, retaining tier-I loot sales.
const cmd=(p,msg)=>{const trader=msg.action==='ship'?'elias':ownerOf(msg.item);
 if(['buy','ship'].includes(msg.action)&&trader)p.profile.traders[trader]=progress({completed:[trader+'_1',trader+'_2']},trader);
 return w.command(p.id,{c:'inventory',trader,...msg});};
const bagTotal=p=>Object.fromEntries(Object.keys(ITEMS).map(id=>[id,(p.profile.inventory.stash[id]||0)+(p.profile.inventory.cargo[id]||0)]));
function validGrid(p) {
  const inv=p.profile.inventory;
  for(const name of ['stash','cargo']) {
    const seen=new Set(), counts={};
    inv.layout[name].forEach((id,i)=>{
      if(!id)return;
      const cells=cellsFor(id,i,name,name==='cargo'?p.ship.holdMax:Infinity,name==='cargo'?p.ship:Infinity);
      assert.ok(cells,`${id} at ${name}:${i} must fit`);
      for(const c of cells){assert.ok(!seen.has(c),'no overlap');seen.add(c);}
      counts[id]=(counts[id]||0)+1;
    });
    assert.deepEqual(counts,inv[name]);
  }
}
test('QA grid: deterministic mixed-size move/swap attempts conserve ownership and valid rectangles',()=>{
  const p=w.join(legacySloop()),inv=p.profile.inventory;
  inv.stash={repair:3,fruit:2,jewels:2,upgrade_gunners:2,battery_medium:1};syncLayout(inv,12);
  const before=bagTotal(p);let seed=751;
  const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let i=0;i<250;i++){
    const source=rand(2)?'cargo':'stash',destination=rand(2)?'cargo':'stash';
    cmd(p,{action:'move',source,destination,from:rand(35),to:rand(35)});
    assert.deepEqual(bagTotal(p),before);validGrid(p);
  }
});
test('QA trader: all purchasable items have exact non-profitable round trips; invalid sales preserve state',()=>{
  const p=w.join({});p.profile.gold=100000;
  for(const [id,d] of Object.entries(ITEMS)){
    if(d.kind==='loot'||d.kind==='gold'||id==='upgrade_strongbox'||d.found)continue;      // found parts are not sold
    const gold=p.profile.gold,count=p.profile.inventory.stash[id]||0;
    cmd(p,{action:'buy',item:id,qty:3});assert.equal(p.profile.gold,gold-d.price*3);
    cmd(p,{action:'sell',item:id,qty:3});assert.equal(p.profile.gold,gold-d.price*3+Math.floor(d.price/2)*3);
    assert.equal(p.profile.inventory.stash[id]||0,count);assert.ok(p.profile.gold<=gold);
  }
  const before=JSON.stringify(p.profile);
  for(const qty of [0,-1,1.1,'1',NaN,Infinity,1000001])cmd(p,{action:'sell',item:'repair',qty});
  assert.equal(JSON.stringify(p.profile),before);
});
test('QA full command loop: gear, launch, search, extract twice, sell once, zero-money recovery',()=>{
  const p=w.join({});cmd(p,{action:'load',item:'repair'});
  cmd(p,{action:'equip',item:'upgrade_stern',source:'stash',slot:'hull',index:0});
  w.command(p.id,{c:'exit'});
  const id=w.nextCrate++;w.crates.set(id,{id,x:p.ship.x,y:p.ship.y,t0:w.t,value:0,source:'Wreck',items:{pearls:2}});
  searchAndTake(w,p,id);searchAndTake(w,p,id);
  assert.equal(p.profile.inventory.cargo.pearls,2);
  w.command(p.id,{c:'enter'});w.command(p.id,{c:'enter'});assert.ok(p.inside);
  cmd(p,{action:'unload',item:'pearls',qty:2});const gold=p.profile.gold;
  cmd(p,{action:'sell',item:'pearls',qty:2});cmd(p,{action:'sell',item:'pearls',qty:2});
  assert.equal(p.profile.gold,gold+ITEMS.pearls.price*2);
  const stash=structuredClone(p.profile.inventory.stash);p.profile.gold=0;
  w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);
  for(let i=0;i<215;i++)w.tick();
  assert.ok(p.inside);assert.deepEqual(p.profile.inventory.stash,stash);assert.deepEqual(p.ship.loadout.upgrades,[]);
  w.command(p.id,{c:'exit'});assert.equal(p.inside,false);assert.equal(p.profile.gold,0);
});
test('QA migration: oversized version-2 mixed cargo is conserved and migration is idempotent',()=>{
  const p=w.join(legacySloop());const saved=structuredClone(p.profile);
  delete saved.fleet; // Explicitly test a pre-fleet save, not a modified fleet compatibility view.
  saved.inventory.version=2;saved.inventory.cargo={jewels:4,upgrade_gunners:3,fruit:5};
  const before=bagTotal({profile:saved});const q=w.join(saved);assert.deepEqual(bagTotal(q),before);
  assert.ok(weight(q.profile.inventory.cargo)<=18);validGrid(q);w.checkpoint(q);
  const again=w.join(structuredClone(q.profile));assert.deepEqual(bagTotal(again),before);validGrid(again);
});
function hostFixture(){
  const world=new World({chart:w.chart,freeRoam:true,npcs:{trader:0,navy:0,raider:0}});let saved;
  const token='b'.repeat(32),host=new Host(world,{load:()=>saved&&structuredClone(saved),save:(_,p)=>{saved=structuredClone(p);},token:()=>token});
  const open=()=>{const s=host.open(()=>{});s.receive(JSON.stringify({t:'hello',token}));return s;};
  return {world,host,open};
}
test('QA host: ordinary disconnect/reconnect saves current damage and cooldown',()=>{
  const {open}=hostFixture(),a=open();a.receive(JSON.stringify({t:'cmd',c:'exit'}));
  a.player.ship.hull=31;a.player.ship.repairCooldown=9;a.close();
  const b=open();assert.equal(b.player.ship.hull,31);assert.equal(b.player.ship.repairCooldown,9);b.close();
});
// Original QA-001/002 regressions are ordinary assertions after PC-002 fixes.
test('QA-001: second connection must resume the latest live ship state',()=>{
  const {open}=hostFixture(),a=open();a.receive(JSON.stringify({t:'cmd',c:'exit'}));
  a.player.ship.hull=31;const b=open();assert.equal(b.player.ship.hull,31);
});
test('QA-002: reconnect must preserve recent-hit extraction restriction',()=>{
  const world=new World({chart:w.chart,freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=world.join({});
  world.command(p.id,{c:'exit'});p.ship.lastHit={by:999,t:world.t};
  world.command(p.id,{c:'enter'});assert.equal(p.inside,false);
  world.checkpoint(p);const saved=structuredClone(p.profile);world.leave(p.id);
  const q=world.join(saved);world.tick();world.command(q.id,{c:'enter'});
  assert.equal(q.inside,false);
});
