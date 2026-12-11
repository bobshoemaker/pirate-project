import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';

test('merge server: private voyages, profile takeover and return home persist fleet safely', async t => {
 const data=await mkdtemp(join(tmpdir(),'pirate-server-test-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DATA_DIR:data,NO_DEBUG:'1'},stdio:['ignore','pipe','pipe']});
 const sockets=[];let log='';child.stderr.on('data',d=>log+=d);
 t.after(async()=>{for(const ws of sockets)ws.close();child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));await rm(data,{recursive:true,force:true});});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout '+log)),15000);child.stdout.on('data',d=>{if(String(d).includes('Serving')){clearTimeout(timer);resolve();}});child.once('error',reject);});
 // abandon: a ship still held at sea for this captain (src/sim/host.js) is given up when the server asks
 async function connect(token,map,{abandon=false}={}) {
  const ws=new WebSocket(`ws://127.0.0.1:${port}/ws${map?'?voyage='+map:''}`);sockets.push(ws);const messages=[];ws.on('message',(d,binary)=>{if(!binary)messages.push(JSON.parse(d));});
  await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});ws.send(JSON.stringify({t:'hello',token,name:'Merge QA'}));
  async function wait(predicate) {for(let i=0;i<200;i++){const m=messages.find(predicate);if(m)return m;await new Promise(r=>setTimeout(r,20));}throw Error('Missing message '+log);}
  const first=await wait(m=>m.t==='welcome'||m.t==='atSea');
  if(first.t==='atSea'){if(!abandon)return {ws,wait,atSea:first};ws.send(JSON.stringify({t:'abandon'}));}
  const welcome=await wait(m=>m.t==='welcome');const snapshot=await wait(m=>m.t==='s');return {ws,wait,welcome,snapshot};
 }
 const a=await connect();assert.equal(a.snapshot.me.inside,true);assert.equal(a.snapshot.me.ship.cls,'starter');
 const token=a.welcome.token;
 const b=await connect(token,'strait');await a.wait(m=>m.t==='kicked');assert.equal(b.welcome.voyage.map,'strait');assert.equal(b.snapshot.me.inside,false);
 const c=await connect(null,'strait');assert.notEqual(c.welcome.token,token);
 const health=await (await fetch(`http://127.0.0.1:${port}/healthz`)).json();assert.equal(health.players,2);assert.equal(health.voyages,2);
 const back=await connect(token,null,{abandon:true});await b.wait(m=>m.t==='kicked');assert.equal(back.snapshot.me.inside,true);assert.equal(back.snapshot.me.fleet.count,0);assert.equal(back.snapshot.me.ship.cls,'starter');assert.deepEqual(back.snapshot.me.inventory.cargo,{});
 assert.equal(log,'');
});

test('server: a captain who drops on a voyage finds the ship held, rejoins her, or gives her up', async t => {
 const data=await mkdtemp(join(tmpdir(),'pirate-server-test-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const child=spawn(process.execPath,['server/server.js'],{env:{...process.env,PORT:String(port),DATA_DIR:data,NO_DEBUG:'1'},stdio:['ignore','pipe','pipe']});
 const sockets=[];let log='';child.stderr.on('data',d=>log+=d);
 t.after(async()=>{for(const ws of sockets)ws.close();child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));await rm(data,{recursive:true,force:true});});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Startup timeout '+log)),15000);child.stdout.on('data',d=>{if(String(d).includes('Serving')){clearTimeout(timer);resolve();}});child.once('error',reject);});
 async function connect(token,map) {
  const ws=new WebSocket(`ws://127.0.0.1:${port}/ws${map?'?voyage='+map:''}`);sockets.push(ws);const messages=[];ws.on('message',(d,binary)=>{if(!binary)messages.push(JSON.parse(d));});
  await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});ws.send(JSON.stringify({t:'hello',token,name:'Away QA'}));
  async function wait(predicate) {for(let i=0;i<250;i++){const m=messages.find(predicate);if(m)return m;await new Promise(r=>setTimeout(r,20));}throw Error('Missing message '+log);}
  return {ws,wait,messages};
 }
 const closed=(ws)=>new Promise(r=>{ws.once('close',r);ws.close();});
 const home=await connect();const token=(await home.wait(m=>m.t==='welcome')).token;await closed(home.ws);
 const out=await connect(token,'strait');const w1=await out.wait(m=>m.t==='welcome');
 // the connection drops mid-voyage
 await closed(out.ws);await new Promise(r=>setTimeout(r,200));
 let health=await (await fetch(`http://127.0.0.1:${port}/healthz`)).json();assert.equal(health.voyages,1,'the voyage is held');
 // back at the cove, they are asked first
 const ask=await connect(token);const atSea=await ask.wait(m=>m.t==='atSea');
 assert.equal(atSea.map,'strait');assert.ok(atSea.left>0);assert.equal(ask.messages.some(m=>m.t==='welcome'),false,'not into the cove yet');
 await closed(ask.ws);
 // rejoin: aboard the same ship, the voyage going on
 const again=await connect(token,'strait');const w2=await again.wait(m=>m.t==='welcome');
 assert.equal(w2.ship,w1.ship,'the same ship');
 const s=await again.wait(m=>m.t==='s');assert.equal(s.me.voyage.done,null);
 health=await (await fetch(`http://127.0.0.1:${port}/healthz`)).json();assert.equal(health.voyages,1,'no second voyage');
 // drop again, then give her up from the cove: into the cove with the beginner boat
 await closed(again.ws);await new Promise(r=>setTimeout(r,200));
 const last=await connect(token);await last.wait(m=>m.t==='atSea');last.ws.send(JSON.stringify({t:'abandon'}));
 await last.wait(m=>m.t==='welcome');const snap=await last.wait(m=>m.t==='s');
 assert.equal(snap.me.inside,true);assert.equal(snap.me.ship.cls,'starter');
 assert.equal(log,'');
});

