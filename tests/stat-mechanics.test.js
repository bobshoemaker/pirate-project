import test from 'node:test';
import assert from 'node:assert/strict';
import { performance, effectiveReduction } from '../src/sim/performance.js';
import { Ship } from '../src/sim/ship.js';
import { World } from '../src/sim/world.js';
import { boardable, boardHull } from '../src/sim/boarding.js';
import { resolveHull, AMMO } from '../src/damage.js';
import { cargoWeight, CONSUMABLES } from '../src/sim/inventory.js';
import { servicePrice } from '../src/sim/fleet.js';
import { CLASSES, defaultLoadout } from '../src/ships.js';
import { shipReport } from '../src/client/hud.js';
const env={wind:{angle:0,x:1,y:0},depth:()=>100};
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function ship(cls='sloop'){const s=new Ship(defaultLoadout(cls),0,0,0);s.sail=2;s.set=[1,1];return s;}
test('performance: every sail/crew/cargo combination is monotonic with a 25% floor',()=>{
 for(let sail=0;sail<=100;sail++)for(let crew=0;crew<=100;crew++)for(const load of [0,.5,1,5]){
  const p=performance(sail/100,crew/100,load);
  for(const key of ['speed','turn','reload','acceleration']){
   assert.ok(p[key]>=.25&&p[key]<=1);
   if(sail<100)assert.ok(performance((sail+1)/100,crew/100,load)[key]>=p[key]);
   if(crew<100)assert.ok(performance(sail/100,(crew+1)/100,load)[key]>=p[key]);
  }
 }
 assert.deepEqual(performance(0,0,1),{speed:.25,turn:.25,reload:.25,acceleration:.25,spread:1.5,cargo:.85});
 close(performance(1,0).speed,.75);close(performance(1,1,1).speed,.85);
});
test('actual simulation: every class still sails at a quarter speed with no sails, no crew and full cargo',()=>{
 for(const cls of Object.keys(CLASSES)){
  const healthy=ship(cls),hurt=ship(cls);hurt.crew=0;hurt.itemCargoWeight=hurt.stats.cargoWeightMax;
  for(const r of hurt.rigs)r.hp=0;
  hurt.wreck={side:1,t:0};hurt.water=100;hurt.rudderHp=0;hurt.pumpsHp=0;
  for(let i=0;i<1800;i++){healthy.step(.1,env,true);hurt.step(.1,env,true);}
  assert.ok(hurt.speed>=healthy.speed*.2499,cls);assert.ok(hurt.speed<=healthy.speed*.2501,cls);
  healthy.helm=hurt.helm=1;healthy.rudder=hurt.rudder=1;
  const a=healthy.heading,b=hurt.heading;healthy.step(.01,env,true);hurt.step(.01,env,true);
  close((hurt.heading-b)/(healthy.heading-a),.25);
 }
});
test('actual firing: zero crew fires, reloads four times slower, and reacts to crew losses mid-reload',()=>{
 const s=ship(),w=Object.assign(Object.create(World.prototype),{pending:[]});
 w.fireBroadsides(s,[1]);s.crew=0;const initial=s.reloadPort;
 s.step(1,env,true);close(s.reloadPort,initial-.25);
 s.step(initial*4,env,true);assert.equal(s.reloadPort,0);
 const before=w.pending.length;w.fireBroadsides(s,[1]);assert.ok(w.pending.length>before);
});
test('hull: zero dies exactly once; zero crew and obsolete flooding do not kill a living ship',()=>{
 const s=ship();let lost=0;const e={...env,onSinking:()=>lost++};
 s.crew=0;s.hull=1;s.water=100;s.leak=999;s.damage(1,e);assert.equal(s.sinking,false);assert.equal(s.water,0);
 s.hull=0;s.damage(.1,e);s.damage(.1,e);assert.equal(s.sinking,true);assert.equal(lost,1);
});
test('boarding: 50 percent for all hulls including boarding specialists, empty crews remain capturable',()=>{
 const a=ship('piragua'),d=ship();d.crew=0;d.hull=50;assert.equal(boardHull(a),50);assert.equal(boardable(d,a),true);
 d.hull=50.01;assert.equal(boardable(d,a),false);d.hull=0;assert.equal(boardable(d,a),false);
});
test('armor: percentage-point penetration is deterministic and never increases unarmored damage',()=>{
 close(effectiveReduction(.3,.1),.2);assert.equal(effectiveReduction(0,.1),0);
 const hit={al:0,ac:5,z:6,top:9,dist:20,dirAl:0};
 const a=ship(),b=ship();a.stats.armor=b.stats.armor=.7;
 resolveHull(a,AMMO.round,hit,()=>.01);resolveHull(b,AMMO.round,hit,()=>.99);close(a.hull,b.hull);
 const c=ship();resolveHull(c,AMMO.round,hit,()=>.01);close((100-a.hull)/(100-c.hull),.8);
 assert.equal(a.leak,0);assert.equal(a.rudderHp,100);assert.equal(a.pumpsHp,100);
});
test('legacy saves, repairs, cargo weight and crew pricing use the new rules',()=>{
 const s=ship(),state=s.state();s.setState({...state,water:98,leak:10,rudderHp:0,pumpsHp:0});
 assert.equal(s.water,0);assert.equal(s.leak,0);assert.equal(s.rudderHp,100);assert.equal(s.pumpsHp,100);
 s.crew=0;s.hull=40;CONSUMABLES.repair.apply(s);assert.equal(s.hull,70);assert.equal(s.crew,0);
 assert.equal(cargoWeight({repair:2}),40);s.itemCargoWeight=40;assert.ok(s.laden>0);
 assert.equal(servicePrice(s),s.crewMax*8);
 const report=shipReport(s);for(const id of ['water','rudder','pumps'])assert.equal(report.rows[id],undefined);
 assert.match(report.rows.crew.text,/Reload/);
});
test('world integration: patching cannot refill crew; paid service charges for actual losses',()=>{
 const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=w.join({});
 p.ship.crew=0;p.ship.wounded=2;p.ship.hull=40;
 w.command(p.id,{c:'patch'});assert.equal(p.ship.crew,0);assert.equal(p.ship.wounded,2);assert.equal(p.ship.hull,70);
 const cost=servicePrice(p.ship);p.profile.gold=cost-1;
 w.command(p.id,{c:'inventory',action:'service'});assert.equal(p.ship.crew,0);
 p.profile.gold=cost;w.command(p.id,{c:'inventory',action:'service'});assert.equal(p.ship.crew,p.ship.crewMax);assert.equal(p.profile.gold,0);assert.equal(p.ship.hull,70);
 w.command(p.id,{c:'inventory',action:'service'});assert.equal(p.profile.gold,0);
});
test('world integration: hull death loses deployed inventory and cannot produce duplicate losses',()=>{
 const w=new World({freeRoam:true,npcs:{trader:0,navy:0,raider:0}}),p=w.join({});
 w.command(p.id,{c:'inventory',action:'load',item:'repair'});w.command(p.id,{c:'exit'});
 p.ship.hull=0;p.ship.damage(.1,w.env);const pending=p.profile.fleet.pendingLoss;
 assert.ok(pending);assert.deepEqual(p.profile.inventory.cargo,{});
 p.ship.damage(.1,w.env);assert.equal(p.profile.fleet.pendingLoss,pending);
});

test('sails cost 50 points of mobility, crew costs 25; sails never affect reload or accuracy',()=>{
 for(const key of ['speed','turn','acceleration']){
  close(performance(0,1)[key],.5);close(performance(1,0)[key],.75);close(performance(0,0)[key],.25);
 }
 for(let crew=0;crew<=100;crew++){
  const healthy=performance(1,crew/100),broken=performance(0,crew/100);
  close(healthy.reload,broken.reload);close(healthy.spread,broken.spread);
  assert.ok(healthy.spread>=1&&healthy.spread<=1.5);
  if(crew<100)assert.ok(performance(1,(crew+1)/100).spread<=healthy.spread);
 }
});
test('crew widens actual broadside and chase shots without changing power; sails do not',()=>{
 const original=Math.random;
 try{
  Math.random=()=>.9;
  for(const end of [0,1,-1]){
   const s=ship();s.speed=0;
   const w=Object.assign(Object.create(World.prototype),{balls:[],nextBall:1,emit:()=>{}});
   const fire=()=>{w.shoot(s,1,0,end);return w.balls.at(-1);};
   const full=fire();for(const r of s.rigs)r.hp=0;const sails=fire();
   close(full.vx,sails.vx);close(full.vy,sails.vy);close(full.vz,sails.vz);
   s.crew=0;const empty=fire();
   // At heading zero transverse scatter is x for broadsides, y for chasers.
   close(Math.abs(end?empty.vy:empty.vx),1.5*Math.abs(end?full.vy:full.vx));
   close(empty.power,full.power);close(empty.g,full.g);
  }
 }finally{Math.random=original;}
});
