import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.js';
import { holdPlan, entryId, bagOf } from '../src/sim/inventory.js';
import { purchasePlan, saleValue, sellPrice } from '../src/sim/traders.js';
import { orderFor } from '../src/client/order.js';
import { traderMenu, sellOffered } from '../src/client/traders.js';

const options={freeRoam:true,npcs:{trader:0,navy:0,raider:0}};
const chart=new World(options).chart;
function setup(profile={},saved) {
  const w=new World({...options,chart,saved}), p=w.join(profile);
  const view=()=>w.me(p), send=order=>w.command(p.id,{c:'inventory',...order});
  view();
  return {w,p,view,send};
}

test('purchase preview is pure, rotated anchor and additional lots persist once across reconnect',()=>{
  const {w,p,view,send}=setup();
  const before=structuredClone(view());
  const order=orderFor(before,'inez','planks_1','stash',34,true);
  order.qty=2;
  const plan=purchasePlan(before,before.ship,order);
  assert.equal(plan.layout[34],'planks_1~');
  assert.equal(plan.price,40);
  assert.deepEqual(before.inventory,view().inventory);
  assert.equal(view().gold,before.gold);
  send(order); send(order);
  const after=view();
  assert.equal(after.gold,before.gold-40);
  assert.equal(after.inventory.layout.stash[34],'planks_1~');
  assert.deepEqual(bagOf(after.inventory.layout.stash),after.inventory.stash);
  assert.equal(after.inventory.stash.planks_1,2);
  w.checkpoint(p);
  const next=setup(structuredClone(p.profile),structuredClone(w.save()));
  next.send(order);
  assert.equal(next.view().gold,after.gold);
  assert.equal(next.view().inventory.layout.stash[34],'planks_1~');
  assert.equal(next.view().inventory.stash.planks_1,2);
});

test('reject occupied, off-grid, cross-chest, stale, locked or unaffordable orders atomically',()=>{
  const {view,send}=setup(), before=structuredClone(view());
  const order=orderFor(before,'inez','planks_1','stash',20);
  for(const bad of [{index:0},{index:29},{index:25,turned:true},{index:-1},{index:1e9},{index:1.5},
    {qty:0},{qty:1.5},{qty:11},{item:'planks_2'},{balance:1},{destination:'equipped'},
    {destination:'cargo',index:0},{destination:'cargo',index:1,vessel:'absent'}]) {
    send({...order,...bad});
    assert.deepEqual(view().inventory,before.inventory);
    assert.equal(view().gold,before.gold);
    assert.equal(view().purchaseRevision,0);
  }
});

test('cargo delivery uses the shaped hold and rejects a batch that only partly fits',()=>{
  const {view,send,p}=setup(), state=view(), s=state.ship;
  const plan=holdPlan(s.cls,s.holdMax);
  const order=orderFor(state,'inez','round_shot_1','cargo',plan.open[0]);
  send({...order,qty:plan.size+1});
  assert.deepEqual(view().inventory.cargo,{});
  assert.equal(view().gold,200);
  send({...order,qty:plan.size});
  assert.equal(view().inventory.cargo.round_shot_1,plan.size);
  assert.equal(p.ship.itemCargoWeight,plan.size*10);
  assert.deepEqual(view().inventory.layout.cargo.map((e,i)=>e?i:null).filter(i=>i!=null),plan.open);
  send(orderFor(view(),'inez','round_shot_1','cargo'));
  assert.equal(view().gold,200-plan.size*12);
});

test('free stock and fleet orders cannot be replayed, even without a change in balance',()=>{
  const {view,p,send}=setup();
  const order=orderFor(view(),'mara','battery_light','stash');
  send(order);send(order);
  assert.equal(view().inventory.stash.battery_light,1);
  assert.equal(view().gold,200);
  p.profile.gold=5000;
  const ship=orderFor(view(),'elias','sloop','fleet');
  send(ship);send(ship);
  assert.equal(view().fleet.count,1);
  assert.equal(view().fleet.activeId,'starter');
  assert.equal(view().gold,3500);
});

test('partial lot sell quote matches payout and stock shows filtered, folded tier previews',()=>{
  const {view,send,p}=setup();
  const inv=p.profile.inventory;
  const i=inv.layout.stash.findLastIndex(e=>entryId(e)==='round_shot_1');
  inv.layout.stash[i]='round_shot_1@12';
  const q=saleValue(inv,'round_shot_1',1,sellPrice('round_shot_1'));
  assert.equal(q,3);
  assert.match(traderMenu(view(),'inez','sell'),/Sell one · 3 gold/);
  send({action:'sell',trader:'inez',item:'round_shot_1'});
  assert.equal(view().gold,200+q);
  const html=traderMenu(view(),'inez','stock','Supplies');
  assert.match(html,/details data-tier="2"/);
  assert.match(html,/data-item="repair"/);
  assert.doesNotMatch(html,/data-item="round_shot_1"/);
});

test('the Sell page holds its offers still: a good sold out keeps its place, marked Sold', () => {
  const { view, send } = setup();
  const held = sellOffered(view(), 'inez');
  assert.ok(held.length > 1, 'the starting stash has more than one thing Inez buys');
  const first = held[0], order = (html) => [...html.matchAll(/<article class="trader-offer[^"]*">.*?<h4>(.*?)<\/h4>/g)].map((m) => m[1]);
  const before = order(traderMenu(view(), 'inez', 'sell', 'All', '', 0, held));
  send({ action: 'sell', trader: 'inez', item: first, qty: view().inventory.stash[first] });
  assert.ok(!view().inventory.stash[first], 'every lot of it was sold');
  const after = traderMenu(view(), 'inez', 'sell', 'All', '', 0, held);
  assert.deepEqual(order(after), before, 'the offers are in the same places as before the sale');
  assert.match(after, /trader-offer locked sold.*?Sold · none left in your stash.*?<button data-action="sold"[^>]*disabled/);
  // on the next visit the page starts fresh, without what was sold
  assert.equal(order(traderMenu(view(), 'inez', 'sell')).length, before.length - 1);
});

test('every stock tile has a line for what is wrong, so tiles are one height', () => {
  const { view } = setup();
  const html = traderMenu(view(), 'mara', 'stock');
  const tiles = html.match(/<button class="stock-tile"[\s\S]*?<\/button>/g);
  assert.ok(tiles.length > 2);
  for (const tile of tiles) assert.match(tile, /<span class="short"[^>]*>[^<]*<\/span><\/button>$/);
  assert.match(html, /<span class="short" title="Short \d+ gold">Short \d+<\/span>/);
});
