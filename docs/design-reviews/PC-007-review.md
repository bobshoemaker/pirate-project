# PC-007 — Equipment and loot systems review

Reviewed 2026-12-10. This is a mechanics and economy sanity review, not a claim of final raid balance.

## Verdict

The additions create useful loadout choices and may proceed to the player's milestone review. Five independent integration tests exercise real movement, authoritative firing, actual hull damage, equipment replacement and save normalization; all pass.

## Gameplay roles checked

- Sprinter sails gather speed sooner after stopping to search. Racing sails accelerate more slowly but outrun standard sails after sustained travel. Maneuvering sails produce a larger heading change under identical steering input. Acceleration bonuses do not improve braking.
- Reinforced ribs provide a larger health reserve without reducing raw incoming damage. Iron bands reduce actual damage without adding health. Both cost mobility and weight.
- Culverins cannot fire grapeshot through input, stale saves, direct projectile calls or fitting a new battery. Legal ammunition is selected before firing; a queued volley retains its selected ammunition when the player subsequently changes selection.
- Chase guns retain their own round/chain restriction. A grapeshot broadside selection cannot produce grapeshot chasers.
- Existing sail/crew damage floors remain independently covered by the stat-mechanics suite.

## Design correction made during review

The proposed 30% iron-band damage reduction was largely dominated by the +40% health ribs. Against round shot's 10-point penetration, it provided only +25% effective durability with worse mobility. Iron bands were increased to 40% reduction: +43% effective durability against round, +61% against chain, and +67% against grape before other fittings. Ribs remain cheaper and more mobile, and added health also protects against damage that bypasses armor. Hull armor stacking remains capped at 60% before penetration.

## Economy checks

Each source has exactly one weighted bonus and weights totaling 100%. Guaranteed fruit, pearls and jewels preserve access to trader contracts. Equipment resale stays at half purchase price, with no buy/sell profit loop; the free beginner battery sells for zero. Higher tiers improve reliable purchasing access while rare loot can reward a lower-tier captain.

| Source | Expected total resale at tier 1 | Tier 3 bonus probability |
| --- | ---: | ---: |
| Merchant ship | 296.63 gold | 4% |
| Pirate ship | 511.10 gold | 10% |
| Wreck | 252.60 gold | 4% |

These are theoretical container values, before carrying-space limits, losses and repair costs. They are not gold per raid. Pirate containers have stronger rewards than merchant containers; equipment-heavy wrecks offer occasional useful finds. Items compete on total resale, value per grid cell, weight, contract usefulness and fitting utility. Pearls remain denser value than the larger emerald necklace; the necklace's role is total payout and contracts rather than best cell efficiency.

## Player review priorities

1. Compare stopping to loot and escaping with sprinter versus racing sails.
2. Fight with culverins at distance and carronades at close range; confirm ammunition restrictions are understandable.
3. Compare ribs and iron bands against round-shot enemies, including repair expenditure and escape ability.
4. Measure actual extracted gold and surviving crew costs. Adjust source probabilities only after observing raid duration, encounter danger and collection rates; those can dominate the theoretical table values.

Scope: ammunition availability is a weapon compatibility rule. Consumable ammunition stocks and per-shot purchase costs are not introduced in this milestone.
