import test from 'node:test';
import assert from 'node:assert/strict';
import { itemCard } from '../src/client/itemcard.js';
import { ITEMS } from '../src/sim/inventory.js';
import { RARES, RARE_FENCE } from '../src/sim/rares.js';
import { sellPrice, TRADERS } from '../src/sim/traders.js';

const p = { inside: true, ship: { cls: 'brig', hull: 90, crew: 8, crewMax: 12, loadout: { cls:'brig', battery:'medium', upgrades:[] } } };
const text = html => html.replaceAll(/<[^>]*>/g,' ').replaceAll(/\s+/g,' ');

test('loot compares value per cell and preserves rare discovery without identifying traders', () => {
  const card = text(itemCard('rum',p,{expanded:true}));
  assert.match(card,/Trade value 110 gold Per cell 27.5 gold Reputation at full sale \+11 Cargo weight 45/);
  assert.match(text(itemCard('fruit~',p)),/1 × 2.*Per cell 14 gold/);
  const id = Object.keys(RARES)[0], buyer = RARES[id].buyer;
  const rich = {...p, traders:{[buyer]:{v:2,rep:300}}};
  const unknown = text(itemCard(id,rich,{expanded:true}));
  assert.ok(unknown.includes('Minimum value '+Math.floor(ITEMS[id].price*RARE_FENCE)+' gold'));
  const known = text(itemCard(id,{...rich, rares:{known:{[id]:buyer}}},{expanded:true}));
  assert.ok(known.includes('Trade value '+sellPrice(id,rich.traders)+' gold'));
  for(const html of [card,known,unknown]) {
    assert.doesNotMatch(html,/Best buyer|Wanted by|Fenced/);
    for(const t of Object.values(TRADERS)) assert.ok(!html.includes(t.name));
  }
});

test('same ammo matches in stock and cargo with correct partial-lot value', () => {
  const stock = itemCard('round_shot_1',p,{stock:true}), partial = itemCard('round_shot_1@12',p,{expanded:true});
  for(const card of [stock,partial]) {
    assert.match(card,/class="matched".*✓ .*Medium guns/);
    assert.equal((card.match(/class="matched"/g)||[]).length,1);
  }
  assert.match(text(stock),/Buy full lot 12 gold Resale 6 gold/);
  assert.match(text(partial),/12\/24 balls.*Resale 3 gold Cargo weight 10.*Armor ignored 10 pts/);
  assert.match(itemCard('swivel_shot_1',p),/No compatible weapon equipped/);
  assert.match(text(itemCard('coin@23',p)),/On extraction 23 gold/);
});

test('hover stays brief and item notes expand only on inspection', () => {
  for(const id of Object.keys(ITEMS)) {
    const brief = itemCard(id,p), inspection = itemCard(id,p,{expanded:true});
    assert.doesNotMatch(brief,/<details|NaN|undefined/);
    assert.doesNotMatch(inspection,/NaN|undefined/);
  }
  assert.match(itemCard('repair',p),/Unused healing/);
  assert.match(itemCard('repair',p,{expanded:true}),/Item notes/);
});
