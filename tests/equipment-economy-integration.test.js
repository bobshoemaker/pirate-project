import test from 'node:test';
import assert from 'node:assert/strict';
import { Ship } from '../src/sim/ship.js';
import { World } from '../src/sim/world.js';
import { AMMO, resolveHull } from '../src/damage.js';
const env={wind:{angle:0,x:1,y:0},depth:()=>100};
const ship=(upgrades=[],battery='medium')=>{const s=new Ship({cls:'frigate',battery,upgrades},0,0,0);s.sail=2;s.set=[1,1];return s;};
const world=()=>Object.assign(Object.create(World.prototype),{pending:[],balls:[],nextBall:1,emit:()=>{}});

test('equipment integration: sprinter accelerates sooner, racing wins sustained travel, maneuvering turns tighter',()=>{
 const plain=ship(),sprint=ship(['sprinter']),racing=ship(['racing']),turning=ship(['maneuvering']);
 for(let i=0;i<10;i++)for(const s of [plain,sprint,racing])s.step(.1,env,true);
 assert.ok(sprint.speed>plain.speed);assert.ok(racing.speed<plain.speed);
 for(let i=0;i<1500;i++)for(const s of [plain,sprint,racing])s.step(.1,env,true);
 assert.ok(racing.speed>plain.speed*1.1);assert.ok(sprint.speed<=plain.speed);
 const fresh=ship();for(const s of [fresh,turning]){s.speed=20;s.helm=1;s.rudder=1;s.step(.1,env,true);}
 assert.ok(turning.heading>fresh.heading*1.15);
 // A gathering-way bonus must not covertly improve braking.
 const normalBrake=ship(),sprintBrake=ship(['sprinter']);
 for(const s of [normalBrake,sprintBrake]){s.speed=100;s.sail=0;s.set=[0,0];s.step(.1,env,true);}
 assert.equal(sprintBrake.speed,normalBrake.speed);
});

test('equipment integration: armor reduces raw damage while ribs add a larger health pool',()=>{
 const plain=ship(),ribs=ship(['ribs']),armor=ship(['ironbands']);
 assert.ok(ribs.stats.hullMax>plain.stats.hullMax);assert.equal(armor.stats.hullMax,plain.stats.hullMax);
 const hit={al:0,ac:5,z:6,top:9,dist:20,dirAl:0,power:1};
 for(const s of [plain,ribs,armor])resolveHull(s,AMMO.round,hit,()=>.99);
 const raw=s=>(100-s.hull)/s.hullScale;
 assert.ok(Math.abs(raw(ribs)-raw(plain))<1e-8);assert.ok(raw(armor)<raw(plain));
 assert.ok(ribs.stats.speed<plain.stats.speed);assert.ok(armor.stats.turn<plain.stats.turn);
});

test('equipment integration: authoritative input enforces battery ammo before firing and freezes volley ammo',()=>{
 const w=world(),s=ship([],'culverin'),p={ship:s,inside:false,id:1};
 s.ammo='chain';   // loaded with chain already: changing the shot draws loaded guns (tests/new-guns.test.js)
 w.applyInput(p,{seq:1,ammo:'chain',act:'fire',sail:2});
 assert.equal(s.ammo,'chain');assert.ok(w.pending.length>0);assert.ok(w.pending.every(v=>v.ammoKind==='chain'));
 w.applyInput(p,{seq:2,ammo:'grape',sail:2});assert.equal(s.ammo,'chain');
 w.applyInput(p,{seq:3,ammo:'round',sail:2});assert.equal(s.ammo,'round');
 for(const v of w.pending)w.shoot(v.ship,v.side,v.along,v.end,v.aim,v.ammoKind);
 assert.ok(w.balls.every(v=>v.kind==='chain'));
 // Direct stale AI/projectile calls cannot bypass the battery restriction.
 w.balls=[];w.shoot(s,1,0,0,null,'grape');assert.ok(w.balls.every(v=>v.kind==='round'));
});

test('equipment integration: chase guns fire whatever shot the broadside has loaded, grape included',()=>{
 for(const [battery,ammo] of [['carronade','grape'],['long','chain'],['medium','round']]){
  const w=world(),s=ship(['chasers'],battery);s.ammo=ammo;
  w.fireChasers(s);assert.equal(w.pending.length,2);assert.ok(w.pending.every(v=>v.ammoKind===ammo));
  for(const v of w.pending)w.shoot(v.ship,v.side,v.along,v.end,v.aim,v.ammoKind);
  assert.ok(w.balls.length&&w.balls.every(v=>v.kind===ammo),battery);assert.equal(s.ammo,ammo);
 }
});

test('equipment integration: equipping a restricted battery preserves condition and replaces incompatible ammo',()=>{
 const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=w.join({loadout:{cls:'sloop',battery:'light',upgrades:[]}});
 p.ship.ammo='grape';p.profile.inventory.stash.battery_culverin=1;
 w.command(p.id,{c:'inventory',action:'equip',item:'battery_culverin',source:'stash',slot:'battery',index:0});
 assert.equal(p.ship.loadout.battery,'culverin');assert.equal(p.ship.ammo,'round');assert.equal(p.ship.hull,100);
 const saved=p.ship.state();saved.ammo='grape';p.ship.setState(saved);assert.equal(p.ship.ammo,'round');
});
