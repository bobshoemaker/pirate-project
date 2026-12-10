import test from 'node:test';
import assert from 'node:assert/strict';
import { Ship } from '../src/sim/ship.js';
import { World } from '../src/sim/world.js';
import { BATTERY, UPGRADES, computeStats } from '../src/ships.js';
import { launch, reach, cleanAim } from '../src/sim/guns.js';
import { AMMO, resolveHull } from '../src/damage.js';
const ship=(battery='medium',upgrades=[])=>new Ship({cls:'frigate',battery,upgrades},0,0,0);
const landing=L=>L.out*(L.vz+Math.sqrt(L.vz**2+2*L.g*L.z))/L.g;
test('equipment: real ballistic reach differs by battery and matches aim preview for all ammunition',()=>{
 for(const ammo of Object.values(AMMO))for(const id of Object.keys(BATTERY)){
  const s=ship(id), max=reach(ammo,s)[1],L=launch(s,1,0,ammo,cleanAim({side:1,range:2000,trav:0}));
  assert.ok(Math.abs(landing(L)-max)<1e-8,id);
  const wanted=max*.7,aimed=launch(s,1,0,ammo,{range:wanted,trav:0});assert.ok(Math.abs(landing(aimed)-wanted)<1e-8,id);
 }
 assert.ok(reach(AMMO.round,ship('long'))[1]>reach(AMMO.round,ship('heavy'))[1]);
 assert.ok(reach(AMMO.round,ship('light'))[1]>reach(AMMO.round,ship('carronade'))[1]);
});
test('equipment: fire cadence, independent banks and authoritative animation events follow battery',()=>{
 for(const id of Object.keys(BATTERY)){
  const s=ship(id),events=[],w=Object.assign(Object.create(World.prototype),{pending:[],balls:[],nextBall:1,emit:e=>events.push(e)});
  w.fireBroadsides(s,[1]);const count=w.pending.length;assert.equal(count,s.gunsReady(1));assert.equal(s.reloadPort,s.stats.reload);assert.equal(s.reloadStbd,0);
  w.fireBroadsides(s,[1]);assert.equal(w.pending.length,count);w.fireBroadsides(s,[-1]);assert.equal(w.pending.length,count*2);
  const times=w.pending.slice(0,count).map(p=>p.t);assert.ok(Math.max(...times)<(count-1)*BATTERY[id].volleyGap+BATTERY[id].volleyJitter+1e-8);
  w.shoot(s,1,s.guns[0]);assert.equal(events[0].battery,id);assert.equal(events[0].recoil,BATTERY[id].recoil);assert.equal(events[0].smoke,BATTERY[id].smoke);assert.ok(w.balls.every(b=>Number.isFinite(b.vx)&&Number.isFinite(b.vz)));
 }
});
test('equipment: armor reduces actual penetrating hull damage independently of added health',()=>{
 const plain=ship(),armored=ship('medium',['oak']);armored.hullScale=plain.hullScale;
 const hit={dist:20,dirAl:0,al:0,ac:5,z:6,top:9,power:1};
 resolveHull(plain,AMMO.round,hit,()=>.01);resolveHull(armored,AMMO.round,hit,()=>.01);
 assert.ok(100-armored.hull < 100-plain.hull);assert.ok(armored.stats.hullMax>plain.stats.hullMax);assert.ok(armored.stats.turn<plain.stats.turn);assert.ok(armored.stats.speed<plain.stats.speed);
});
test('equipment: rigging changes actual helm and sail response with directional tradeoffs',()=>{
 const normal=ship(),tight=ship('medium',['tight']),canvas=ship('medium',['canvas']);
 const env={wind:{angle:0,x:1,y:0},depth:()=>100};
 for(const s of [normal,tight,canvas]){s.set=[0,0];s.helm=1;s.sail=2;s.step(.1,env,true);}
 assert.ok(tight.rudder>normal.rudder);assert.ok(canvas.rudder<normal.rudder);assert.ok(canvas.set[0]<normal.set[0]);
 assert.ok(tight.stats.polar(.7)>normal.stats.polar(.7));assert.ok(tight.stats.polar(3)<normal.stats.polar(3));
});
test('equipment: every fitting has finite effects and specialized guns retain a cost',()=>{
 for(const id of Object.keys(UPGRADES)){const st=computeStats({cls:'frigate',battery:'light',upgrades:[id]},5);for(const key of ['hullMax','speed','turn','armor','helmResponse','sailTime','range'])assert.ok(Number.isFinite(st[key])&&st[key]>0,id+':'+key);}
 const medium=BATTERY.medium;for(const id of ['heavy','carronade','long'])assert.ok(BATTERY[id].reload>medium.reload);
 assert.ok(BATTERY.long.power<medium.power);assert.ok(BATTERY.carronade.range<medium.range);
});
test('equipment: actual shot scatter is narrower for long guns than carronades',()=>{
 const original=Math.random;
 try {
  Math.random=()=>0.9;
  const spreads={};
  for(const id of ['long','carronade']){
   const s=ship(id),w=Object.assign(Object.create(World.prototype),{balls:[],nextBall:1,emit:()=>{}});
   w.shoot(s,1,0,0,{range:60,trav:0});spreads[id]=Math.abs(w.balls[0].vx);
  }
  assert.ok(spreads.long<spreads.carronade);
 } finally {Math.random=original;}
});
