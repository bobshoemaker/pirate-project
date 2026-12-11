import {ownerOf, progress} from '../src/sim/traders.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {World} from '../src/sim/world.js';
import {equipmentIds} from '../src/sim/inventory.js';
const quiet={freeRoam:true,npcs:{trader:0,navy:0,raider:0}};
const chart=new World(quiet).chart;
const setup=(profile={},saved)=>{const w=new World({...quiet,chart,saved}),p=w.join(profile);return {w,p};};
// Fleet/resource regressions explicitly unlock the purchase trader; tier gates are tested separately.
const cmd=(w,p,action,item,extra={})=>{const trader=action==='ship'?'elias':ownerOf(item);
 if(['buy','ship'].includes(action)&&trader)p.profile.traders[trader]=progress({completed:[trader+'_1',trader+'_2']},trader);
 return w.command(p.id,{c:'inventory',action,item,trader,...extra});};
const buy=(w,p,cls)=>{cmd(w,p,'ship',cls);return p.profile.fleet.owned.at(-1).id;};
const select=(w,p,id)=>cmd(w,p,'selectShip',id);
const json=v=>JSON.parse(JSON.stringify(v));
function restart(w,p){w.checkpoint(p);return setup(json(p.profile),json(w.save()));}
function totals(w,p){w.checkpoint(p);const out={...p.profile.inventory.stash};for(const v of [p.profile.fleet.starter,...p.profile.fleet.owned]){for(const [id,n] of Object.entries(v.cargo))out[id]=(out[id]||0)+n;for(const id of equipmentIds(v.loadout))out[id]=(out[id]||0)+1;}return out;}
function lose(w,p){p.ship.sinking=true;w.onSinking(p.ship);}
function recover(w,p){for(let i=0;i<220&&!p.inside;i++)w.tick();assert.ok(p.inside);}

test('QA fleet: five duplicate-class IDs, atomic cap/invalid/raid rejection, ownership across switches',()=>{
 const {w,p}=setup();p.profile.gold=30000;const ids=Array.from({length:5},()=>buy(w,p,'sloop'));
 assert.equal(new Set(ids).size,5);assert.equal(p.profile.fleet.activeId,'starter');
 w.checkpoint(p);const before=json(p.profile);
 for(const cls of ['sloop','brig','starter','unknown'])cmd(w,p,'ship',cls);
 assert.deepEqual(p.profile,before);
 select(w,p,ids[0]);cmd(w,p,'equip','upgrade_stern',{source:'stash',slot:'hull',index:0});cmd(w,p,'load','repair');
 select(w,p,ids[1]);cmd(w,p,'equip','upgrade_swivels',{source:'stash',slot:'guns',index:0});cmd(w,p,'load','boost');
 const owned=totals(w,p);
 for(let i=0;i<12;i++){select(w,p,ids[i%2]);assert.deepEqual(totals(w,p),owned);assert.deepEqual(p.ship.loadout.upgrades,i%2?['swivels']:['stern']);}
 w.command(p.id,{c:'exit'});w.checkpoint(p);const sea=json(p.profile);
 select(w,p,'starter');cmd(w,p,'ship','sloop');assert.deepEqual(p.profile,sea);
});

test('QA fleet: large parked cargo anchors and damaged state survive smaller vessel and fresh-world restart',()=>{
 let {w,p}=setup();p.profile.gold=20000;const big=buy(w,p,'frigate'),small=buy(w,p,'sloop');select(w,p,big);
 w.me(p);cmd(w,p,'move',undefined,{source:'stash',destination:'cargo',from:p.profile.inventory.layout.stash.indexOf('repair'),to:35});
 assert.equal(p.profile.inventory.layout.cargo[35],'repair');
 p.ship.hull=67;p.ship.crew=30;p.ship.water=4;p.ship.leak=2;p.ship.rudderHp=71;p.ship.pumpsHp=83;p.ship.repairCooldown=8;
 p.ship.rigs[0].hp=77;select(w,p,small);const parked=json(p.profile.fleet.owned.find(v=>v.id===big));
 assert.equal(p.ship.holdMax,12);assert.deepEqual(p.profile.inventory.cargo,{});
 ({w,p}=restart(w,p));assert.deepEqual(p.profile.fleet.owned.find(v=>v.id===big),parked);
 select(w,p,big);assert.equal(p.profile.inventory.layout.cargo[35],'repair');
 for(const [key,value] of Object.entries({hull:67,crew:30,water:0,leak:0,rudderHp:100,pumpsHp:100,repairCooldown:8}))assert.equal(p.ship[key],value,key);
 assert.equal(p.ship.rigs[0].hp,77);
});

test('QA fleet: exact same-class loss through two pending restarts preserves parked beginner and reserves',()=>{
 let {w,p}=setup();p.profile.gold=20000;
 cmd(w,p,'equip','upgrade_stern',{source:'stash',slot:'hull',index:0});cmd(w,p,'load','repair');p.ship.hull=61;p.ship.crew=8;p.ship.water=3;
 const a=buy(w,p,'sloop'),b=buy(w,p,'sloop');select(w,p,b);cmd(w,p,'load','boost');p.ship.hull=82;
 select(w,p,a);cmd(w,p,'equip','upgrade_swivels',{source:'stash',slot:'guns',index:0});cmd(w,p,'load','repair');
 w.checkpoint(p);const starter=json(p.profile.fleet.starter),reserve=json(p.profile.fleet.owned.find(v=>v.id===b)),stash=json(p.profile.inventory.stash);
 w.command(p.id,{c:'exit'});lose(w,p);w.onSinking(p.ship);for(let i=0;i<30;i++)w.tick();
 for(let n=0;n<2;n++){({w,p}=restart(w,p));assert.equal(p.profile.fleet.pendingLoss.vesselId,a);assert.ok(!p.profile.fleet.owned.some(v=>v.id===a));assert.deepEqual(p.profile.fleet.owned.find(v=>v.id===b),reserve);}
 recover(w,p);assert.equal(p.profile.fleet.activeId,'starter');assert.equal(p.ship.hull,61);assert.equal(p.ship.water,0);assert.equal(p.ship.crew,8);
 assert.deepEqual(p.profile.inventory.cargo,starter.cargo);assert.deepEqual(p.ship.loadout,starter.loadout);assert.deepEqual(p.profile.inventory.stash,stash);
 assert.deepEqual(p.profile.fleet.owned.find(v=>v.id===b),reserve);
 const next=buy(w,p,'sloop');assert.ok(![a,b].includes(next),'lost ID never reused');
});

test('QA fleet: active legacy raid migration preserves exact equipment and cargo through repeat restart',()=>{
 let {w,p}=setup({loadout:{cls:'brig',battery:'medium',upgrades:['carpenter']}});
 p.profile.inventory.ships=['sloop','brig','frigate','brig'];p.profile.inventory.cargo={pearls:2};p.profile.inventory.stash={upgrade_hold:1};
 w.command(p.id,{c:'exit'});p.ship.hull=59;w.checkpoint(p);const legacy=json(p.profile);delete legacy.fleet;
 ({w,p}=setup(legacy,json(w.save())));assert.equal(p.inside,false);assert.equal(p.ship.hull,59);assert.equal(p.profile.fleet.owned.length,3);
 const owned=totals(w,p);assert.equal(owned.upgrade_carpenter,1);assert.equal(owned.battery_medium,1);assert.equal(owned.pearls,2);assert.equal(owned.upgrade_hold,1);
 ({w,p}=restart(w,p));assert.deepEqual(totals(w,p),owned);assert.equal(p.ship.hull,59);assert.equal(p.inside,false);
});

test('QA fleet: recent-hit remaining lock uses restored time in a new World',()=>{
 let {w,p}=setup();w.t=100;w.command(p.id,{c:'exit'});p.ship.lastHit={by:999,t:95};
 ({w,p}=restart(w,p));assert.equal(w.t,100);w.tick();w.command(p.id,{c:'enter'});assert.equal(p.inside,false);
 w.t=126;w.command(p.id,{c:'enter'});assert.equal(p.inside,true);
});

test('QA fleet: accepted quarters cycles really execute and conserve depleted resources',()=>{
 const {w,p}=setup({loadout:{cls:'sloop',battery:'light',upgrades:[]}});p.profile.gold=5000;
 cmd(w,p,'buy','upgrade_quarters');p.ship.crew=19;cmd(w,p,'equip','upgrade_quarters',{source:'stash',slot:'crew',index:0});
 assert.ok(p.ship.loadout.upgrades.includes('quarters'));assert.equal(p.ship.crew,19);
 p.ship.crew=24;p.ship.hull=99;p.ship.wounded=1;p.ship.spares=0;p.ship.reload=.8;
 for(let i=0;i<3;i++){
  cmd(w,p,'unequip','upgrade_quarters',{destination:'stash'});assert.ok(!p.ship.loadout.upgrades.includes('quarters'));
  cmd(w,p,'equip','upgrade_quarters',{source:'stash',slot:'crew',index:0});assert.ok(p.ship.loadout.upgrades.includes('quarters'));
  assert.equal(p.ship.crew,20);assert.equal(p.ship.hull,99);assert.equal(p.ship.wounded,1);assert.equal(p.ship.spares,0);assert.equal(p.ship.reload,.8);
 }
});

test('QA-003: paid explicit provisioning enables first jury repair, spent charge survives refit/switch/restart',()=>{
 let {w,p}=setup({loadout:{cls:'sloop',battery:'light',upgrades:[]}});p.profile.gold=10000;
 const active=p.profile.fleet.activeId,other=buy(w,p,'sloop');
 cmd(w,p,'buy','upgrade_spars');cmd(w,p,'equip','upgrade_spars',{source:'stash',slot:'rig',index:0});
 assert.equal(p.ship.spares,0);const gold=p.profile.gold;cmd(w,p,'service');assert.equal(p.profile.gold,gold-35);assert.equal(p.ship.spares,1);
 const mast=p.ship.mastNames[0];p.ship.felled[mast]=true;p.ship.masts[mast]=0;p.ship.wreck=null;
 for(let i=0;i<10;i++)p.ship.repair(1,w.env);assert.equal(p.ship.felled[mast],true);assert.equal(p.ship.juryT,10);
 ({w,p}=restart(w,p));assert.equal(p.ship.juryT,10);assert.equal(p.ship.masts[mast],0);
 for(let i=0;i<16;i++)p.ship.repair(1,w.env);assert.equal(p.ship.felled[mast],false);assert.equal(p.ship.masts[mast],35);assert.equal(p.ship.spares,0);
 // Allow legitimate refit gate; no resource refill in this test setup.
 p.ship.masts[mast]=100;for(const r of p.ship.rigs)r.hp=100;
 cmd(w,p,'unequip','upgrade_spars',{destination:'stash'});assert.ok(!p.ship.loadout.upgrades.includes('spars'));
 cmd(w,p,'equip','upgrade_spars',{source:'stash',slot:'rig',index:0});assert.ok(p.ship.loadout.upgrades.includes('spars'));assert.equal(p.ship.spares,0);
 select(w,p,other);select(w,p,active);({w,p}=restart(w,p));assert.equal(p.ship.spares,0);
 cmd(w,p,'service');assert.equal(p.ship.spares,1);cmd(w,p,'unequip','upgrade_spars',{destination:'stash'});
 assert.ok(!p.ship.loadout.upgrades.includes('spars'));assert.equal(p.ship.spares,1);
 p.ship.felled[mast]=true;p.ship.wreck=null;for(let i=0;i<40;i++)p.ship.repair(1,w.env);
 assert.equal(p.ship.felled[mast],true);assert.equal(p.ship.spares,1);
});

test('QA service: per-crew cost, no-op/poor/wrong-home/raid/pending rollback, no damage healing or reserve mutation',()=>{
 const {w,p}=setup();p.profile.gold=5000;const other=buy(w,p,'sloop');select(w,p,other);p.ship.crew=16;select(w,p,'starter');
 const reserve=json(p.profile.fleet.owned);p.ship.crew=7;p.ship.wounded=2;
 Object.assign(p.ship,{hull:67,water:3,leak:2,fire:.1,reload:.8,reloadChase:.5,repairCooldown:8,ammo:'chain',lastHit:{by:999,t:0}});
 p.ship.rigs[0].hp=71;p.ship.masts[p.ship.mastNames[0]]=42;p.ship.gunsUp[-1][0]=false;
 const before=p.ship.state(),gold=p.profile.gold;cmd(w,p,'service');
 assert.equal(p.profile.gold,gold-40);assert.equal(p.ship.crew,12);assert.equal(p.ship.wounded,0);
 for(const key of Object.keys(before).filter(k=>!['crew','wounded','spares'].includes(k)))assert.deepEqual(p.ship.state()[key],before[key],key);
 assert.deepEqual(p.profile.fleet.owned,reserve);
 const unchanged=()=>({ship:json(p.ship.state()),gold:p.profile.gold,fleet:json(p.profile.fleet),cargo:json(p.profile.inventory.cargo),stash:json(p.profile.inventory.stash)});
 let snapshot=unchanged();cmd(w,p,'service');assert.deepEqual(unchanged(),snapshot);
 p.ship.crew=8;p.profile.gold=34;snapshot=unchanged();cmd(w,p,'service');assert.deepEqual(unchanged(),snapshot);
 p.profile.gold=100;const home=p.atBase;p.atBase=null;snapshot=unchanged();cmd(w,p,'service');assert.deepEqual(unchanged(),snapshot);p.atBase=home;
 w.command(p.id,{c:'exit'});assert.equal(p.inside,false);snapshot=unchanged();cmd(w,p,'service');assert.deepEqual(unchanged(),snapshot);
 lose(w,p);snapshot=unchanged();cmd(w,p,'service');assert.deepEqual(unchanged(),snapshot);
});
