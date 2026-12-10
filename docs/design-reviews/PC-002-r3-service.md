# PC-002 r3 service addendum — Accept for implementation

December 9, 2026. **Decision: Accept** the proposed r3 service addendum in `docs/content/PC-002-individual-fleet.md`; prior r2 fleet scope remains accepted. This resolves the design disposition of QA-003; actual correctness remains subject to implementation and independent retest.

Preserving spent resources across fitting changes correctly blocks free replenishment, but newly fitted spare spars then have zero charge and cannot deliver their advertised use. Extra quarters similarly raises capacity without hiring the missing crew. An explicit home service makes both effects usable without turning equipment swaps into repairs.

## Accepted behavior

- Active-vessel **Recrew & provision · 35 gold**, only at the player's safe hideout, with no sinking/pending loss.
- Available when crew is below its fitted maximum or fitted jury capacity exceeds current spare charge. Validate location, need, and funds before mutation. No need or insufficient funds means no charge and no changes.
- Fill crew to fitted maximum, clear wounded count to avoid double replenishment, and set spare charge to fitted jury capacity. It grants no inventory item, vessel, transferable currency, or resale value.
- Preserve hull/rig/gun/pump/rudder damage, leaks, water, fire, ammo, reloads, repair cooldown, and recent-hit protection. The normal checkpoint must capture the resulting active-vessel resources.
- No automatic service on fitting, switching, reconnect, or another vessel's loss. Repeated service without newly missing resources must be a no-op.
- Jury recovery requires both spare charge and the fitted jury upgrade. Removing the fitting cannot leave its active effect enabled; re-equipping alone retains only an unconsumed existing charge.
- UI displays crew/max, usable fitted spare charge, price, and newly fitted quarters/spars provisioning guidance. Clearly distinguish resource service from hull repair.

## Economy and scope

35 gold equals one repair kit and is 17.5% of initial 200 gold. Against the PC-001 wreck table's 253 generated gross expectation it is about 13.8%, but neither that ratio nor generated table value establishes actual affordability per successful beginner voyage. There is no direct buy/service/resale profit because resources are not sellable and ship sale is absent.

Existing damage-gated home Patch/refit can already replenish crew/spares without this fee. Retaining that route means the new service is a convenience for otherwise healthy vessels, **not a universal attrition sink**. Deliberately taking damage to qualify for free servicing remains a possible design incentive; disclose it, do not claim the 35-gold fee fixes the broader repair economy. A future trader proposal must account for both routes.

Do not add recruitment inventories, per-item spar charges, or a wider repair rewrite here. If crew servicing with no fitted spars normalizes a retained but unusable spare to zero, the UI should show only usable fitted charge; no item ownership is removed by this resource normalization.

## Conformance gates

Independent QA must verify first-install plus explicit service enables actual jury recovery, unfitted spars cannot repair a mast, crew capacity becomes usable, payment happens once, poor/no-op/sea/pending-loss requests preserve state, and unrelated damage/timers remain unchanged. Refit/switch/reconnect cycles after spending a spare cannot refill it. Keep active-vessel changes isolated from parked fleet resources.

The fleet milestone still awaits final conformance and a verified playable personal-review handoff. This addendum is a current-milestone usability fix, not authorization to begin trader implementation or another batch before the user's review gate.
