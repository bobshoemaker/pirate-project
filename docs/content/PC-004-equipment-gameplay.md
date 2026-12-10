# PC-004 — Equipment with distinct combat and sailing roles

## Design intent

Equipment should change how a captain approaches a raid, rather than make every
higher-tier purchase a universal improvement. Preserve existing item ownership,
footprints, trader gates, ship fitting limits, and prices for this review milestone.
The following numbers are initial tuning, not a claim of completed economy balance.

## Cannon batteries

Multipliers compare with medium guns on the same hull, with the same crew and
ammunition. Reload is a duration: a larger value is slower. Actual handling also
includes battery weight. Round, chain, and grape remain separate ammunition choices.

| Battery | Damage | Reload duration | Reach | Scatter | Firing behavior and role |
|---|---:|---:|---:|---:|---|
| Light | 0.65 | 0.72 | 0.85 | 1.10 | Fast ripple, small flash/smoke/recoil; repeated harassment and inexpensive recovery runs |
| Medium | 1.00 | 1.00 | 1.00 | 1.00 | Even rolling broadside; flexible baseline |
| Heavy | 1.50 | 1.65 | 1.10 | 1.15 | Slow rolling thunder, strongest recoil; damaging firing passes with a long punishable reload |
| Carronade | 1.65 | 1.30 | 0.55 | 1.80 | Near-simultaneous burst and dense smoke; close ambushes, poor pursuit against ranged opponents |
| Long | 0.85 | 1.40 | 1.45 | 0.50 | Deliberate precise ripple, lighter smoke; spacing and aimed fire, weak sustained close damage |

Per-gun base damage/reload ratios are approximately 0.90, 1.00, 0.91, 1.27, and
0.61 relative to medium. Carronades buy their close-range advantage with reach and
scatter; long guns pay for safety and precision. Heavy guns emphasize alpha damage,
not superior sustained damage. Existing range energy loss further differentiates
carronades and long guns. Broadside banks still reload independently.

Reach now affects real ballistics and the shared aiming preview. Aim leading accounts
for battery velocity. Horizontal and vertical scatter both respect the battery.
NPC captains scale their desired fighting distance to their battery's reach.
The server emits battery-specific flash, smoke, and recoil values, so observers see
the same weapon identity. No extra pellets are added: grape remains the anti-crew ammo.

## Hull fittings

These modifiers stack with existing fitting weight penalties and consume hull slots.
Hull strength changes the damage required to sink a ship; the HUD's hull remains a
percentage of that strength. Armor reduces direct cannon hull damage; penetration
resistance reduces the chance of penetrating hits and their associated effects.
Armor does not protect against fire, grounding, or all other damage sources.

| Fitting | Benefit | Cost / gameplay role |
|---|---|---|
| Doubled oak | +30% hull, -20% penetration chance, -10% direct hull damage | -6% speed, -12% turn, +15% inertia, heavy weight; commit to a brawl |
| Copper | +8% speed | -4% turn; chase or escape, no armor |
| Reinforced stern | +8% hull, half extra stern-raking harm | -4% turn; protect a retreat, not immunity to stern fire |
| Bulkheads | +10% hull, -40% shot-hole flooding | -2% speed, -3% turn; time to repair/extract |
| Chain pumps | +60% pumping, reduced pump critical vulnerability | -1% speed plus fitting weight; needs living crew |
| Lined magazine | Half fire starts, -40% fire spread | -2% turn; specialized fire insurance |

## Rigging fittings

| Fitting | Benefit | Cost / gameplay role |
|---|---|---|
| Heavy canvas | -30% sail shot damage | -3% speed, +20% sail-change duration, -10% helm response; resilient but sluggish |
| Studding sails | +16% downwind drive | +25% sail-change duration, -6% turn, +10% sail damage; choose a favorable escape heading |
| Spare spars | One provisioned replacement mast | +8% sail-change duration and heavy weight; contingency, not passive healing |
| Chain slings | -70% yard critical chance, -25% mast damage | -5% sail/capstan handling; protect rig integrity |
| Tight rigging | About 5 degrees closer to wind, +20% helm response, +6% turn | -6% downwind drive; tacking and precise positioning |

## Other existing equipment: retain specialized jobs

- Chase guns: forward/astern pressure while pursuing or fleeing. Keep separate reload
  and existing fixed chaser ballistics; fitting heavy batteries does not buff them.
- Swivel guns: automatic close anti-crew pressure, competing for a weapon slot.
- Gunlocks: faster, tighter broadsides. A strong reliability choice, constrained by
  weapon slots and its price; does not remove a battery's range limitation.
- Extra quarters: crew capacity, with paid provisioning required to fill berths.
- Master gunner: faster loading; crew-slot competition with survival specialists.
- Carpenter's crew: repair and leak control; does not erase burst damage immediately.
- Sailmaker: limited sail recovery at sea; does not make a fallen mast whole.
- Surgeon: casualty recovery, not instant crew replenishment.
- Marines: short-range crew pressure; useful in an aggressive boarding loadout.
- Bosun: faster sails and capstan; complements deliberate control builds.
- Extra hold: more loot space; opportunity and slot cost, with existing cargo drag.
- Strongbox: legacy only; protection remains inactive and it is not newly sold.

## Review loadouts and counterplay

1. **Raider:** light guns, copper, tight rigging. Frequent attacks and maneuverability;
   poor armor and weak individual hits. Cannot win by trading hull damage indefinitely.
2. **Brawler:** heavy guns, oak, chain slings. Strong firing pass and resilience;
   heavy fittings constrain ship choice, escape speed, and turn response.
3. **Ambusher:** carronades, reinforced stern, studding sails. Close burst followed
   by a downwind exit; misses and unfavorable wind punish the commitment.
4. **Skirmisher:** long guns, copper, tight rigging. Accurate ranged passes;
   expensive fittings and weak close sustained fire. Avoid being pinned or boarded.
5. **Salvager:** medium/light guns, bulkheads or pumps, spare spars, extra hold.
   Survival and cargo utility, sacrificing combat-specialist slots.

These are roles, not guaranteed legal recipes on every hull: slot and tonnage checks
remain authoritative. A beginner boat cannot carry every premium fitting.

## Player-facing review and validation

Inventory now shows an expandable performance readout: hull strength, direct armor,
penetration resistance, speed, turn rate, helm response, sail handling, reload,
power, reach, and scatter. Item descriptions explain each updated tradeoff.

Regression tests cover true ballistic reach/aim agreement for every ammo and battery,
volley timing and independent banks, authoritative effect events, actual armor damage,
helm/sail movement, and finite fitting stats, alongside existing inventory/fleet/trader
checks. Personal playtesting should assess whether close bursts are readable, long guns
can be countered, and heavy builds still have reasonable extraction opportunities.
Do not expand the catalog again until this milestone has received player review.

Validation result (2026-12-10): 73/73 automated tests passed. Browser smoke passed
for online hideout entry, inventory performance display, fitting a reinforced stern
(hull strength 30 to 32, turn rate 100% to 91% including fitting weight), raid
launch, and return home. No browser errors were recorded. Battery effect events and
ballistics are covered automatically; comparative animation readability and combat
balance across all five batteries remain part of the personal playtest.
