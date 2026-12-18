import { ownerOf, progress } from '../src/sim/traders.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { defaultLoadout } from '../src/ships.js';
const setup=(profile={})=>{
 const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=w.join(profile);
 const cmd=(action,item,extra={})=>w.command(p.id,{c:'inventory',action,item,trader:action==='ship'?'elias':ownerOf(item),...extra});
 return {w,p,cmd};
};
const buy=(p,cmd,cls='sloop')=>{cmd('ship',cls);return p.profile.fleet.owned.at(-1).id;};
const finishLoss=(w)=>{for(let i=0;i<220;i++)w.tick();};

test('fleet fresh beginner and five unique owned hulls, duplicates, no cap/affordability charges',()=>{
 const {p,cmd}=setup();assert.equal(p.ship.cls,'starter');assert.equal(p.ship.holdMax,12);assert.equal(p.profile.fleet.owned.length,0);
 assert.ok(p.ship.stats.ok);assert.equal(p.ship.stats.weight,3.5999999999999996);
 const empty=JSON.stringify(p.profile.fleet);cmd('ship','sloop');assert.equal(JSON.stringify(p.profile.fleet),empty);assert.equal(p.profile.gold,200);
 p.profile.gold=20000;for(let i=0;i<5;i++)buy(p,cmd);
 assert.equal(new Set(p.profile.fleet.owned.map(v=>v.id)).size,5);assert.equal(p.profile.fleet.activeId,'starter');
 assert.equal(p.profile.gold,12500);const full=JSON.stringify(p.profile.fleet);cmd('ship','brig');assert.equal(JSON.stringify(p.profile.fleet),full);assert.equal(p.profile.gold,12500);
 cmd('ship','starter');assert.equal(p.profile.gold,12500);
});

test('fleet switches preserve distinct same-class gear cargo layouts and condition; raid commands reject',()=>{
 const {w,p,cmd}=setup();p.profile.gold=20000;const a=buy(p,cmd),b=buy(p,cmd);
 cmd('selectShip',a);cmd('load','repair');cmd('equip','upgrade_stern',{source:'stash',slot:'hull',index:0});p.ship.hull=73;p.ship.water=2;p.ship.crew=8;p.ship.reload=1;
 w.checkpoint(p);const savedA=structuredClone(p.profile.fleet.owned[0]);
 cmd('selectShip',b);assert.equal(p.ship.hull,100);assert.deepEqual(p.profile.inventory.cargo,{});cmd('load','boost');p.ship.hull=81;
 cmd('selectShip',a);assert.equal(p.ship.hull,73);assert.equal(p.ship.water,0);assert.equal(p.ship.crew,8);assert.equal(p.ship.reload,1);assert.deepEqual(p.ship.loadout.upgrades,['stern']);assert.deepEqual(p.profile.inventory.cargo,{repair:1});assert.deepEqual(p.profile.inventory.layout.cargo,savedA.layout);
 cmd('selectShip',b);assert.equal(p.ship.hull,81);assert.deepEqual(p.profile.inventory.cargo,{boost:1});
 w.command(p.id,{c:'exit'});const gold=p.profile.gold;cmd('selectShip',a);cmd('ship','sloop');assert.equal(p.profile.fleet.activeId,b);assert.equal(p.profile.gold,gold);
 w.checkpoint(p);const profile=JSON.parse(JSON.stringify(p.profile));const world=w.save();const w2=new World({saved:world,freeRoam:true,npcs:{trader:0,navy:0,raider:0}});const q=w2.join(profile);assert.equal(q.profile.fleet.activeId,b);assert.equal(q.ship.hull,81);assert.deepEqual(q.profile.fleet.owned.find(v=>v.id===a),p.profile.fleet.owned.find(v=>v.id===a));
});

test('owned sinking and pending restart preserve damaged equipped cargo-loaded parked beginner',()=>{
 const {w,p,cmd}=setup();p.profile.gold=5000;cmd('load','repair');cmd('equip','upgrade_stern',{source:'stash',slot:'hull',index:0});p.ship.hull=65;p.ship.water=3;p.ship.repairCooldown=9;
 const id=buy(p,cmd);cmd('selectShip',id);const parked=structuredClone(p.profile.fleet.starter);const stash=structuredClone(p.profile.inventory.stash);
 w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);w.onSinking(p.ship);assert.equal(p.profile.fleet.owned.length,0);w.checkpoint(p);
 const w2=new World({saved:w.save(),freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),q=w2.join(JSON.parse(JSON.stringify(p.profile)));
 finishLoss(w2);assert.equal(q.inside,true);assert.equal(q.profile.fleet.activeId,'starter');assert.equal(q.profile.fleet.owned.length,0);
 assert.equal(q.ship.hull,65);assert.equal(q.ship.water,0);assert.ok(q.ship.repairCooldown<=9 && q.ship.repairCooldown>8);
 assert.deepEqual(q.ship.loadout,parked.loadout);assert.deepEqual(q.profile.inventory.cargo,parked.cargo);assert.deepEqual(q.profile.inventory.stash,stash);
});

test('beginner own repeated loss grants no gear/cargo and reserve vessels remain intact',()=>{
 const {w,p,cmd}=setup();p.profile.gold=5000;buy(p,cmd);cmd('load','repair');cmd('equip','upgrade_stern',{source:'stash',slot:'hull',index:0});const reserve=structuredClone(p.profile.fleet.owned),stash=structuredClone(p.profile.inventory.stash);
 for(let n=0;n<2;n++){w.command(p.id,{c:'exit'});p.ship.sinking=true;w.onSinking(p.ship);finishLoss(w);assert.equal(p.ship.cls,'starter');assert.equal(p.ship.hull,100);assert.deepEqual(p.ship.loadout.upgrades,[]);assert.deepEqual(p.profile.inventory.cargo,{});assert.deepEqual(p.profile.fleet.owned,reserve);assert.deepEqual(p.profile.inventory.stash,stash);}
});

test('legacy migration preserves active gear once, reserve hulls get only free guns, repeat join stable',()=>{
 const profile={loadout:{cls:'brig',battery:'medium',upgrades:['carpenter']},inventory:{version:3,ships:['brig','sloop','frigate','brig'],stash:{upgrade_hold:1},cargo:{pearls:1},layout:{stash:['upgrade_hold'],cargo:['pearls']}}};
 const {w,p}=setup(profile);assert.equal(p.profile.fleet.owned.length,3);assert.equal(p.ship.cls,'brig');assert.deepEqual(p.ship.loadout.upgrades,['carpenter']);assert.deepEqual(p.profile.inventory.stash,{upgrade_hold:1,round_shot_1:5,swivel_shot_1:2},'and, once, a stock of shot');
 for(const v of p.profile.fleet.owned.slice(1)){assert.equal(v.loadout.battery,'light');assert.deepEqual(v.loadout.upgrades,[]);}
 w.checkpoint(p);const saved=JSON.parse(JSON.stringify(p.profile));const {p:q}=setup(saved);const expected=structuredClone(p.profile.fleet.owned); expected[0].condition.id=q.profile.fleet.owned[0].condition.id; assert.deepEqual(q.profile.fleet.owned,expected);assert.deepEqual(q.profile.inventory.cargo,{pearls:1});
});

test('equipment cycles preserve survivors damage and resources; yard cannot change vessel class',()=>{
 const {w,p,cmd}=setup({loadout:defaultLoadout('sloop')});p.profile.gold=5000;cmd('buy','upgrade_quarters');cmd('equip','upgrade_quarters',{source:'stash',slot:'crew',index:0});assert.equal(p.ship.crew,20);assert.equal(p.ship.crewMax,25);
 p.ship.crew=10;p.ship.hull=99;p.ship.water=0;p.ship.reload=.8;p.ship.reloadChase=.5;p.ship.ammo='chain';p.ship.repairCooldown=6;
 cmd('unequip','upgrade_quarters',{destination:'stash'});cmd('equip','upgrade_quarters',{source:'stash',slot:'crew',index:0});
 assert.equal(p.ship.crew,10);assert.equal(p.ship.hull,99);assert.equal(p.ship.water,0);assert.equal(p.ship.reload,.8);assert.equal(p.ship.reloadChase,.5);assert.equal(p.ship.ammo,'chain');assert.equal(p.ship.repairCooldown,6);
 const old=p.profile.fleet.activeId;w.command(p.id,{c:'yard',loadout:defaultLoadout('frigate')});assert.equal(p.ship.cls,'sloop');assert.equal(p.profile.fleet.activeId,old);
});

test('explicit provisioning restores fitted resources only, charges once and enables jury repair',()=>{
 const {w,p,cmd}=setup({loadout:defaultLoadout('sloop')});p.profile.gold=10000;const other=buy(p,cmd);
 p.profile.traders.tom=progress({completed:['tom_1']},'tom');cmd('buy','upgrade_spars');cmd('equip','upgrade_spars',{source:'stash',slot:'rig',index:0});assert.equal(p.ship.spares,0);
 cmd('buy','upgrade_quarters');cmd('equip','upgrade_quarters',{source:'stash',slot:'crew',index:0});assert.equal(p.ship.crew,20);
 p.ship.hull=97;p.ship.water=.2;p.ship.leak=.3;p.ship.fire=.1;p.ship.reload=1;p.ship.reloadChase=2;p.ship.repairCooldown=4;p.ship.ammo='chain';p.ship.lastHit={by:999,t:0};p.ship.wounded=2;
 const gold=p.profile.gold;const before=p.ship.state();cmd('service');assert.equal(p.profile.gold,gold-75);assert.equal(p.ship.crew,25);assert.equal(p.ship.wounded,0);assert.equal(p.ship.spares,1);
 for(const k of ['hull','water','leak','fire','reload','reloadChase','repairCooldown','ammo','lastHit'])assert.deepEqual(p.ship.state()[k],before[k],k);
 cmd('service');assert.equal(p.profile.gold,gold-75);
 p.ship.fire=0;p.ship.lastHit=null;p.ship.hull=100;p.ship.water=0;p.ship.leak=0;
 const mast=p.ship.mastNames[0];p.ship.felled[mast]=true;p.ship.wreck=null;
 for(let i=0;i<27;i++)p.ship.repair(1,w.env);
 assert.equal(p.ship.felled[mast],false);assert.equal(p.ship.spares,0);assert.equal(p.ship.masts[mast],35);
 // Recover healthy fitting eligibility while retaining the spent resource.
 p.ship.masts[mast]=100;for(const rig of p.ship.rigs)rig.hp=100;
 cmd('unequip','upgrade_spars',{destination:'stash'});assert.ok(!p.ship.loadout.upgrades.includes('spars'));
 cmd('equip','upgrade_spars',{source:'stash',slot:'rig',index:0});assert.ok(p.ship.loadout.upgrades.includes('spars'));assert.equal(p.ship.spares,0);
 cmd('selectShip',other);cmd('selectShip','v1');assert.equal(p.ship.spares,0);
 w.checkpoint(p);const {p:q}=setup(JSON.parse(JSON.stringify(p.profile)));assert.equal(q.ship.spares,0);
 p.profile.gold=0;cmd('service');assert.equal(p.ship.spares,0);p.profile.gold=100;
 w.command(p.id,{c:'exit'});cmd('service');assert.equal(p.ship.spares,0);assert.equal(p.profile.gold,100);
 p.ship.sinking=true;w.onSinking(p.ship);cmd('service');assert.equal(p.profile.gold,100);
});

test('unfitted spare resource cannot rig a mast and parked vessel service is isolated',()=>{
 const {p,w,cmd}=setup({loadout:defaultLoadout('sloop')});p.profile.gold=5000;
 const other=buy(p,cmd);p.ship.spares=1;p.ship.crew=17;const mast=p.ship.mastNames[0];p.ship.felled[mast]=true;p.ship.wreck=null;
 for(let i=0;i<40;i++)p.ship.repair(1,w.env);assert.equal(p.ship.felled[mast],true);assert.equal(p.ship.spares,1);
 cmd('selectShip',other);const parked=structuredClone(p.profile.fleet.owned[0]);p.ship.crew=10;cmd('service');assert.equal(p.ship.crew,20);assert.deepEqual(p.profile.fleet.owned[0],parked);
 cmd('selectShip','v1');assert.equal(p.ship.crew,17);assert.equal(p.ship.spares,1);assert.equal(p.ship.felled[mast],true);
});

test('paid repair at home: hull past the patch level for a fee, everything else kept; refused when sound, poor or away',()=>{
 const {w,p,cmd}=setup({loadout:defaultLoadout('sloop')});
 const patch=w.bases.get(p.atBase).stats.patch;assert.ok(patch<100);
 p.ship.hull=40;p.ship.crew=12;p.ship.wounded=3;p.ship.ammo='chain';for(const rig of p.ship.rigs)rig.hp=50;
 const price=Math.round((100-patch)/100*200);assert.equal(w.me(p).repairCost,price);
 p.profile.gold=price-1;cmd('repair');assert.equal(p.ship.hull,40);assert.equal(p.profile.gold,price-1);
 p.profile.gold=price+5;cmd('repair');assert.equal(p.profile.gold,5);assert.equal(p.ship.hull,100);assert.equal(p.ship.rigging,1);
 assert.equal(p.ship.crew,12);assert.equal(p.ship.wounded,3);assert.equal(p.ship.ammo,'chain');
 assert.equal(w.me(p).repairCost,0);cmd('repair');assert.equal(p.profile.gold,5);
 // the yard's fee only for the hull above what her own carpenters patch: below it, the price stops growing
 p.ship.hull=patch+10;assert.equal(w.me(p).repairCost,20*2);
 // the repair is kept when she is saved and comes back
 p.profile.gold=100;cmd('repair');w.checkpoint(p);const {p:q}=setup(JSON.parse(JSON.stringify(p.profile)));assert.equal(q.ship.hull,100);
 // not at sea
 p.ship.hull=50;w.command(p.id,{c:'exit'});assert.equal(w.me(p).repairCost,0);cmd('repair');assert.equal(p.ship.hull,50);assert.equal(p.profile.gold,60);
});
