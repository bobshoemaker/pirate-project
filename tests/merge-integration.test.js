import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { Voyage } from '../src/sim/voyage.js';
import { Ship } from '../src/sim/ship.js';
import { CLASSES, classesIn, defaultLoadout } from '../src/ships.js';
import { buyVessel, vessel } from '../src/sim/fleet.js';
import polys from '../assets/maps/strait.js';
const quiet = {npcs:{trader:0,navy:0,raider:0}};
const home = () => {const w=new World(quiet); return [w,w.join({gold:10000})];};
function prepared() {
 const [w,p]=home(); buyVessel(p.profile,'sloop'); w.selectVessel(p,p.profile.fleet.owned[0].id,()=>{});
 p.profile.inventory.cargo={repair:1,pearls:1};p.ship.hull=72;p.ship.reloadPort=1;p.ship.reloadStbd=2;
 w.checkpoint(p);return [w,p];
}
test('merge: every regional class has finite cargo capacity and beginner stays out of NPC pools',()=>{
 for (const cls of Object.keys(CLASSES)) {const s=new Ship(defaultLoadout(cls));assert.ok(Number.isFinite(s.holdMax)&&s.holdMax>0,cls);}
 assert.ok(!classesIn('caribbean').includes('starter'));assert.ok(classesIn('caribbean').includes('piragua'));
});
test('merge: old reload saves migrate without losing independent broadside timers',()=>{
 const s=new Ship(defaultLoadout('sloop'));const old=s.state();delete old.reloadPort;delete old.reloadStbd;s.setState({...old,reload:1.5});assert.equal(s.reloadPort,1.5);assert.equal(s.reloadStbd,1.5);
 s.setState({...s.state(),reload:3,reloadPort:1,reloadStbd:2});assert.equal(s.reloadPort,1);assert.equal(s.reloadStbd,2);
});
test('merge: existing regional ship survives fleet migration',()=>{
 const w=new World(quiet),p=w.join({loadout:defaultLoadout('schooner')});assert.equal(vessel(p.profile).cls,'schooner');assert.equal(p.ship.cls,'schooner');
});
test('merge: voyage deploys owned gear and cargo, consumes supplies, preserves escape condition once',()=>{
 const [w,p]=prepared(),v=new Voyage('strait',polys,quiet),q=v.join(structuredClone(p.profile));
 assert.equal(q.ship.cls,'sloop');assert.equal(q.ship.hull,72);assert.deepEqual(q.profile.inventory.cargo,{repair:1,pearls:1});
 assert.equal(q.ship.reloadPort,1);assert.equal(q.ship.reloadStbd,2);
 v.command(q.id,{c:'inventory',action:'use',item:'repair'});assert.equal(q.ship.hull,100);assert.equal(q.profile.inventory.cargo.repair,undefined);
 q.ship.cargo=3;const gold=q.profile.gold;v.finish(q,'escaped');v.finish(q,'escaped');v.checkpoint(q);
 assert.equal(q.profile.gold,gold+3);assert.equal(q.profile.inventory.raid,null);
 const back=new World({...quiet,saved:w.save()}),r=back.join(structuredClone(q.profile));assert.equal(r.inside,true);assert.equal(r.ship.cls,'sloop');assert.equal(r.ship.hull,100);assert.deepEqual(r.profile.inventory.cargo,{pearls:1});
});
test('merge: voyage sinking loses only deployed ship across later ticks and reconnect',()=>{
 const [w,p]=prepared();p.profile.fleet.starter.cargo={boost:1};const parked=structuredClone(p.profile.fleet.starter);
 const v=new Voyage('strait',polys,quiet),q=v.join(structuredClone(p.profile));q.ship.sinking=true;v.onSinking(q.ship);
 for(let i=0;i<280;i++)v.tick();v.me(q);v.checkpoint(q);
 assert.equal(q.voyage.done.result,'sunk');assert.equal(q.profile.fleet.owned.length,0);assert.deepEqual(q.profile.fleet.starter,parked);
 const back=new World({...quiet,saved:w.save()}),r=back.join(structuredClone(q.profile));assert.equal(r.ship.cls,'starter');assert.deepEqual(r.profile.inventory.cargo,{boost:1});
});
test('merge: abandoned and interrupted map voyages cannot bring their deployed ship home',()=>{
 for(const mode of ['leave','interrupted']) {
 const [w,p]=prepared(),v=new Voyage('strait',polys,quiet),q=v.join(structuredClone(p.profile));
 if(mode==='leave')v.leave(q.id);v.checkpoint(q);
 const back=new World({...quiet,saved:w.save()}),r=back.join(structuredClone(q.profile));assert.equal(r.profile.fleet.owned.length,0);assert.equal(r.ship.cls,'starter');assert.deepEqual(r.profile.inventory.cargo,{});
 }
});
