import { ownerOf, progress } from '../src/sim/traders.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { ITEMS, raidLoot, occupiedSlots, cellsFor, canPack } from '../src/sim/inventory.js';

const sale = bag => Object.entries(bag).reduce((sum,[id,n]) => {
  assert.ok(ITEMS[id], `known loot ${id}`);
  return sum+n*(ITEMS[id].kind==='loot' ? ITEMS[id].price : Math.floor(ITEMS[id].price/2));
},0);
const setup = () => {
  const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}), p=w.join({loadout:{cls:'sloop',battery:'light',upgrades:[]}});
  const cmd=(action,item,extra={})=>w.command(p.id,{c:'inventory',action,item,trader:action==='ship'?'elias':ownerOf(item),...extra});
  return {w,p,cmd};
};

test('PC-001 approved branch boundaries preserve contents and pickup order',()=>{
  const cases=[
    ['Merchant ship',0,{fruit:2,pearls:1,battery_medium:1}],
    ['Merchant ship',.20-Number.EPSILON,{fruit:2,pearls:1,battery_medium:1}],
    ['Merchant ship',.20,{fruit:2,pearls:1,upgrade_canvas:1}],
    ['Merchant ship',.35-Number.EPSILON,{fruit:2,pearls:1,upgrade_canvas:1}],
    ['Merchant ship',.35,{fruit:2,pearls:1,repair:1}],
    ['Pirate ship',.50-Number.EPSILON,{jewels:1,boost:1,upgrade_swivels:1}],
    ['Pirate ship',.50,{jewels:1,boost:1,upgrade_gunners:1}],
  ];
  for(const [lo,hi,id] of [[0,.2,'upgrade_stern'],[.2,.4,'upgrade_carpenter'],[.4,.6,'upgrade_hold'],[.6,.8,'jewels'],[.8,1,null]]) {
    for(const r of [lo,hi-Number.EPSILON]) cases.push(['Wreck',r,{fruit:1,repair:1,...(id?{[id]:1}:{})}]);
  }
  for(const [source,r,expected] of cases) {
    const actual=raidLoot(source,r);
    assert.deepEqual(actual,expected,`${source} ${r}`);
    assert.deepEqual(Object.keys(actual),Object.keys(expected));
    assert.ok(canPack(actual,12));
  }
  assert.deepEqual(raidLoot('Other wreck',.9),{fruit:1,repair:1});
});

test('PC-001 generated average value and area match accepted containment',()=>{
  for(const [source,value,cells] of [['Merchant ship',204.55,6.75],['Pirate ship',537,7],['Wreck',253,5]]) {
    let v=0,c=0;
    for(let i=0;i<100;i++){const bag=raidLoot(source,(i+.5)/100);v+=sale(bag);c+=occupiedSlots(bag);}
    assert.ok(Math.abs(v/100-value)<1e-9);assert.equal(c/100,cells);
  }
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
  const {w,p,cmd}=setup();cmd('load','repair',{qty:2});cmd('load','boost');w.command(p.id,{c:'exit'});
  const search=()=>{
    const id=w.nextCrate++;
    w.crates.set(id,{id,x:p.ship.x,y:p.ship.y,value:50,t0:w.t,source:'Wreck',items:raidLoot('Wreck',.3)});
    w.command(p.id,{c:'search',id});return id;
  };
  const first=search();assert.equal(w.crates.has(first),false);assert.equal(occupiedSlots(p.profile.inventory.cargo),8);
  const second=search();assert.equal(occupiedSlots(p.profile.inventory.cargo),11);
  assert.deepEqual(w.crates.get(second).items,{upgrade_carpenter:1});
  w.checkpoint(p);
  const inv=p.profile.inventory, anchor=inv.layout.cargo.indexOf('upgrade_carpenter');
  assert.deepEqual(cellsFor('upgrade_carpenter',anchor,'cargo',12),[anchor,anchor+4]);
  assert.equal(canPack({...inv.cargo,upgrade_carpenter:2},12),false);
  const saved=structuredClone(p.profile);w.leave(p.id);const q=w.join(saved);
  assert.deepEqual(q.profile.inventory.cargo,{repair:4,boost:1,fruit:2,upgrade_carpenter:1});
  assert.deepEqual(w.crates.get(second).items,{upgrade_carpenter:1});
  w.command(q.id,{c:'search',id:second});assert.equal(q.profile.inventory.cargo.upgrade_carpenter,1);
  assert.deepEqual(w.crates.get(second).items,{upgrade_carpenter:1});
  w.tick(); // Recompute home proximity after reconnect before requesting extraction.
  w.command(q.id,{c:'enter'});assert.equal(q.inside,true);
  w.command(q.id,{c:'inventory',action:'unload',item:'upgrade_carpenter'});
  assert.equal(q.profile.inventory.stash.upgrade_carpenter,1);
});

test('PC-001 recovered carpenter requires home and correct station; deployed fitting is lost',()=>{
  const {w,p}=setup();w.command(p.id,{c:'exit'});
  const id=w.nextCrate++;w.crates.set(id,{id,x:p.ship.x,y:p.ship.y,value:50,t0:w.t,source:'Wreck',items:raidLoot('Wreck',.3)});
  w.command(p.id,{c:'search',id});
  const equip=slot=>w.command(p.id,{c:'inventory',action:'equip',item:'upgrade_carpenter',source:'cargo',slot,index:0});
  equip('crew');assert.deepEqual(p.ship.loadout.upgrades,[]);
  w.command(p.id,{c:'enter'});assert.equal(p.inside,true);
  equip('rig');assert.equal(p.profile.inventory.cargo.upgrade_carpenter,1);
  equip('crew');assert.deepEqual(p.ship.loadout.upgrades,['carpenter']);assert.equal(p.profile.inventory.cargo.upgrade_carpenter,undefined);
  const stash=structuredClone(p.profile.inventory.stash);
  w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);
  for(let i=0;i<220;i++)w.tick();
  assert.equal(p.inside,true);assert.deepEqual(p.ship.loadout.upgrades,[]);
  assert.deepEqual(p.profile.inventory.stash,stash);assert.deepEqual(p.profile.inventory.cargo,{});
});
