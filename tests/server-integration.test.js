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
 async function connect(token,map) {
  const ws=new WebSocket(`ws://127.0.0.1:${port}/ws${map?'?voyage='+map:''}`);sockets.push(ws);const messages=[];ws.on('message',(d,binary)=>{if(!binary)messages.push(JSON.parse(d));});
  await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});ws.send(JSON.stringify({t:'hello',token,name:'Merge QA'}));
  async function wait(predicate) {for(let i=0;i<200;i++){const m=messages.find(predicate);if(m)return m;await new Promise(r=>setTimeout(r,20));}throw Error('Missing message '+log);}
  const welcome=await wait(m=>m.t==='welcome');const snapshot=await wait(m=>m.t==='s');return {ws,wait,welcome,snapshot};
 }
 const a=await connect();assert.equal(a.snapshot.me.inside,true);assert.equal(a.snapshot.me.ship.cls,'starter');
 const token=a.welcome.token;
 const b=await connect(token,'strait');await a.wait(m=>m.t==='kicked');assert.equal(b.welcome.voyage.map,'strait');assert.equal(b.snapshot.me.inside,false);
 const c=await connect(null,'strait');assert.notEqual(c.welcome.token,token);
 const health=await (await fetch(`http://127.0.0.1:${port}/healthz`)).json();assert.equal(health.players,2);assert.equal(health.voyages,2);
 const back=await connect(token);await b.wait(m=>m.t==='kicked');assert.equal(back.snapshot.me.inside,true);assert.equal(back.snapshot.me.fleet.count,0);assert.equal(back.snapshot.me.ship.cls,'starter');assert.deepEqual(back.snapshot.me.inventory.cargo,{});
 assert.equal(log,'');
});
