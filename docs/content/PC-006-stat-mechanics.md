# PC-006: Hull, sails and crew

## Intent

Keep equipment roles and extraction risk meaningful without a compounding damage spiral that leaves a surviving ship unable to play. This is an initial balance pass for personal playtesting, not a claim of optimal balance without player data.

## Performance contract

Hull is a percentage of the fitted ship's maximum health internally; the HUD displays actual current/max health. Zero hull immediately starts sinking. Hull at 50% or less is boardable, including by boarding-specialist ships. Existing range, speed and attacking-crew requirements remain. Zero defending crew does not make a ship immune to capture.

Sail health is the normalized drive-weighted health of the ship's canvas. Crew health is surviving hands / maximum hands; equipped specialists remain separate items. No sails and no crew still allow firing, sailing, steering, sail handling and acceleration. An intentional emergency abstraction supplies 25% capability, with no new items required.

For each health fraction `h`, use `h^0.75`: early losses are gentler, late losses matter more. With transformed sail health S and crew health C:

- Speed efficiency: max(0.25, (0.25 + 0.5 S + 0.25 C) × cargo multiplier).
- Turning: 0.25 + 0.5 S + 0.25 C.
- Reload rate / sail handling: 0.25 + 0.75 C. Actual reload seconds = fitted reload / rate. Changes in crew affect an ongoing reload immediately.
- Acceleration: 0.25 + 0.5 S + 0.25 C, applied to the fitted acceleration response.
- Scatter multiplier: 1 + 0.5 × (1 − C), for broadside and chase projectile variation. Sails never affect reload or scatter. Healthy-crew equipment accuracy is unchanged.
- Cargo multiplier: 1 − 0.15 × min(1, cargo weight / weight capacity).

| Sails and crew remaining | Speed, empty hold | Turning / reload / acceleration |
| --- | --- | --- |
| 100% | 100% | 100% |
| 75% | 85% | 85% |
| 50% | 70% | 70% |
| 25% | 52% | 52% |
| 0% | 25% | 25% |

With only crew depleted, speed and turning remain 75%; with only sails depleted, speed and turning remain 50%. The final speed floor includes cargo. Acceleration remains relative to the same fitted, laden ship. Wind direction, sail setting, anchors, collisions and boarding still constrain movement normally; the floor is not a guarantee of a fixed world velocity while anchored or sailing into the wind.

Turning uses speed normalized by damage efficiency so reduced forward speed does not apply a second hidden steering penalty. Fallen-mast wreckage remains visual and repairable but adds no extra drag or forced turn. Hull damage adds no slowdown. Fire does not multiply performance below the floor.

## Damage and equipment

Projectile hull damage = ammo hull damage × gun power × distance energy × hull tuning × (1 − effective reduction). Hull is converted to a percentage of fitted maximum health. Raking retains a modest hull bonus and larger crew exposure, reduced by stern reinforcement.

Armor reduction stacks multiplicatively, capped at 60%. Ammo penetration subtracts percentage points: round 10, chain 2, grape 0. Penetration is deterministic and cannot amplify damage on unarmored hulls. Armor protects projectile hull damage; sails and crew use their own ammo coefficients. Collision and internal fire remain separate hazards.

Round shot is the hull/armor choice. Chain targets sails and mast structure. Grape fires four pellets with high crew exposure and little hull damage. Ordinary projectile crew casualty rates are 35% of the previous values; mast-fall casualty mean drops from two to half a hand. This leaves crew as a longer-lived raid resource while preserving grape and boarding specialization.

Existing equipment gun range, base scatter, base reload, broadside animation and power remain. Crew attrition widens shot variation up to 1.5× as an initial playtest tuning, without reducing nominal power or range. Hull gear now specializes as follows:

- Doubled oak: +30% hull, 25% reduction; weight, speed, turning and acceleration costs.
- Reinforced bulkheads: +10% hull, 15% reduction; modest speed/turn costs.
- Internal bracing: +15% hull, −1% speed, no reduction. Reuses the old pump item's ID, price, footprint and trader tier so existing ownership is preserved.
- Copper: speed specialist, no armor.
- Stern: health and raking resistance.
- Magazine: fire protection.

Flooding, leaks, pump management and rudder damage no longer affect play and are absent from the condition UI. Legacy network/save fields serialize inert defaults; old condition saves are normalized on load. Steering input itself remains.

## Cargo and recovery economy

Grid capacity and cargo weight are distinct. Every ship has 20 weight units per inventory cell; items use explicit weight or a footprint-based fallback. Loading, unloading, looting, switching ships, snapshots and simulation ticks keep item weight synchronized. Heavy cargo reduces speed by at most 15% and adds inertia. Fitted gear's weight penalties remain separate.

Hull kits heal hull only. Surgeon recovery takes 45 seconds per wounded hand, only for casualties the surgeon saved; dead crew do not regenerate. At-home recruitment costs 8 gold per missing hand, plus 35 per fitted spare, with a 35-gold minimum. Full service is a free no-op. Full starter replenishment costs 96 gold; a 60-hand frigate costs 480. Crew persists through extraction, switching and restart. Shipyard and cove repairs do not provide free replacements. Rescues/exploration remain finite in-raid recovery opportunities.

## Review checklist

1. Compare full health, half sails/crew, and empty sails/crew on the same fitted ship.
2. Verify that chain creates pursuit opportunities while the disabled ship can escape.
3. Compare grape's crew attrition with round shot's hull damage; avoid making crew replacement dominate profit from a successful raid.
4. Try oak/short-range guns versus a fast long-gun ship: each should have an engagement it wants.
5. Review reload, speed, armor, weight and service prices in Inventory; confirm no flooding/pump/rudder bars remain.
6. Evaluate encounter length and survival rates in real raids before changing trader prices further.
