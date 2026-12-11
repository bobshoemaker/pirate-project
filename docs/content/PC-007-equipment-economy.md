# PC-007: Equipment and loot economy

## Intent

Make loadouts a choice of engagement and handling, not a linear quality ladder. This is a first balance pass for personal review; raid profit and survival telemetry are still needed. This catalog supersedes PC-001 loot probabilities, while retaining its ownership, partial pickup, extraction and loss rules.

## New equipment

All additions are sold by Mara. Trader reputation gates purchases; recovered equipment can be fitted immediately at home, rewarding exploration before a tier unlock. Existing item IDs, ownership, prices and contract requirements remain compatible.

| Item | Tier | Buy / sell gold | Cargo cells | Role and tradeoff |
| --- | --- | --- | --- | --- |
| Falconets | 1 | 160 / 80 | 2 × 1 | Skirmisher battery. Very rapid reload and light fittings, but weak individual hits, short reach and loose grouping. Uses round, chain and grape. Ammo: round shot, chain shot, grapeshot. |
| Culverins | 2 | 320 / 160 | 3 × 2 | Escort battery. Accurate mid-to-long range fire and modest extra punch, traded for weight and 20% slower reload. Uses round and chain only. Ammo: round shot, chain shot. |
| Handy lateen sails | 2 | 650 / 325 | 2 × 1 | +20% turn rate and +15% helm response, but -6% speed. Cross an enemy broadside and bring your loaded bank to bear sooner. |
| Quick-setting sails | 2 | 750 / 375 | 2 × 1 | +30% acceleration and 20% faster sail changes, but -5% turn rate and 10% more sail damage. Regain speed after stopping to loot. |
| Racing canvas | 3 | 1000 / 500 | 3 × 1 | +12% speed, but 15% slower acceleration, -6% turn rate and 20% more sail damage. Best for sustained pursuit with intact sails. |
| Reinforced ribs | 2 | 1000 / 500 | 2 × 2 | +40% hull, no damage reduction. -4% speed, -6% turn rate and 10% slower acceleration. A large repairable health reserve against penetrating fire. |
| Iron hull bands | 3 | 1300 / 650 | 2 × 2 | 40% hull damage reduction before penetration, no added hull health. -5% speed, -8% turn rate and 12% slower acceleration. Strongest against low-penetration shot. |

Stats are fitting modifiers before the ship class, fitted tonnage and hull/sail/crew condition model. Guns do not change armor penetration directly: the chosen supported ammo determines penetration. Armor protects hull only. Ribs are cheaper and more mobile, and their raw health protects against collision and internal fire as well as shot. Iron bands have about 43% effective hull health against round shot after its 10-point penetration, compared with ribs’ 40% added health; their advantage grows against low-penetration projectiles. Armor does not protect against collision or internal fire. Equipment resale is half purchase price at every trader tier. Free beginner light guns resell for zero. No trader sells delivery goods.

## Trade goods

| Find | Tom tier 1 value | Cells | Weight |
| --- | --- | --- | --- |
| Spice chest | 140 | 2 × 1 | 15 |
| Silk bolts | 220 | 3 × 1 | 12 |
| Salvaged iron | 60 | 2 × 1 | 35 |

Spices and silk reward compact hauling; iron is a low-value heavy salvage option to replace when better cargo appears. Existing pearls remain 80 gold per cell, jewels 60 per cell but 240 total and required for contracts. No crafted goods, ammo purchase cost or new quest gates are introduced in this pass. Existing sprite icons are reused.

## Source pools

Every container gives its fixed basics plus exactly one weighted bonus. Percentages are per container, not per item slot. Basics are taken first when the hold is nearly full, and remaining items stay in the source. No reward is multiplied by ship size; large combat victories and small ones currently use the same source pool.

### Merchant ship

Guaranteed: 2 × Tropical fruit, 1 × Pearl necklace. Expected total resale to the appropriate traders (Tom tier 1 for trade goods): **296.63 gold**, if every item is recovered.

| Bonus | Chance |
| --- | --- |
| Medium guns | 12% |
| Heavy canvas | 8% |
| Hull repair kit | 24% |
| Spice chest | 20% |
| Silk bolts | 12% |
| Handy lateen sails | 5% |
| Quick-setting sails | 4% |
| Reinforced bulkheads | 3% |
| Falconets | 8% |
| Racing canvas | 2% |
| Copper sheathing | 2% |

### Pirate ship

Guaranteed: 1 × Emerald necklace, 1 × Sail stimulant. Expected total resale to the appropriate traders (Tom tier 1 for trade goods): **511.10 gold**, if every item is recovered.

| Bonus | Chance |
| --- | --- |
| Swivel guns | 15% |
| Falconets | 12% |
| Carronades | 12% |
| Heavy guns | 10% |
| Culverins | 10% |
| Handy lateen sails | 7% |
| Quick-setting sails | 7% |
| Reinforced ribs | 7% |
| Iron hull bands | 4% |
| Long guns | 4% |
| Master gunner | 10% |
| Racing canvas | 2% |

### Wreck

Guaranteed: 1 × Tropical fruit, 1 × Hull repair kit. Expected total resale to the appropriate traders (Tom tier 1 for trade goods): **252.60 gold**, if every item is recovered.

| Bonus | Chance |
| --- | --- |
| Reinforced stern | 12% |
| Carpenter’s crew | 10% |
| Extra hold | 10% |
| Salvaged iron | 20% |
| Spice chest | 10% |
| Pearl necklace | 8% |
| Internal bracing | 8% |
| Medium guns | 6% |
| Reinforced ribs | 5% |
| Quick-setting sails | 4% |
| Iron hull bands | 2% |
| Long guns | 2% |
| Emerald necklace | 3% |

## Economy guardrails and review

Tier-3 gear is 4% of merchant finds, 10% of pirate finds and 4% of wreck finds. Pirates still have the highest expected payout and the largest average package; merchants specialize in sails and valuable freight, wrecks in basic fittings and salvage. Values exclude any separate gold reward, cargo left behind, repairs and casualties. Existing 8-gold crew replacement and 35-gold small repairs remain meaningful deductions. A 1,500-gold sloop takes roughly five completely recovered merchant containers before costs; actual extraction profit should be lower.

Review at this milestone: compare trading profit after crew recovery, how often a small hold leaves valuable gear behind, and whether hunting easy wrecks outperforms fighting pirates. Trader tier access is not a power guarantee; gun ammo restrictions and sail/hull tradeoffs must create viable different builds. If free-roam wreck respawning is farmed, change encounter availability or refresh behavior before broadly inflating item prices.
