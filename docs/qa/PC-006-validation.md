# PC-006 validation

- Full suite after integrating remote inventory changes: 93/93 passed (`npm test`).
- Swept all 101 × 101 sail/crew health pairs at four cargo loads; speed, turning, reload and acceleration stay monotonic and at least 25%.
- Simulated every ship class to cruising speed with zero crew, zero sails, full cargo and fallen-mast wreckage: 25% of unloaded healthy speed; normalized turning also 25%.
- Verified zero-crew firing, four-times-longer reload, and immediate reload response to mid-cycle casualties.
- Verified hull-zero loss, no duplicate loss callback, inventory loss, no flooding death, 50% boarding eligibility including zero defending crew, deterministic armor penetration and old-save normalization.
- Verified repair kits and free cove patching do not replace crew; recruitment uses the actual missing crew count and rejects insufficient funds.
- Existing inventory, fleet, trader, voyage and live-server persistence tests pass.
- Ran the updated ammo sampling tool; round shot deals about 2 hull points per medium-gun side hit at 40 px, with about 0.37 expected crew casualties on the gun deck. Crew effects remain stochastic.
- Browser smoke test on the combined build: hideout and inventory load, performance panel readable, no console errors. Loading one repair kit changes weight from 0 to 20/160 and displayed speed efficiency from 100% to 98%. Removed condition bars are absent.
- Review server: http://127.0.0.1:8097/?name=StatReview (separate disposable save data).

Combat pacing, equipment matchup balance and the affordability of crew replacement still need personal raid playtesting. Automated checks establish the mechanics and bounds; they do not establish optimal player balance.

## Sail / crew weighting revision

All 95 tests pass. Added single-system endpoint checks (broken sails 50%, depleted crew 75%, both 25%), sail independence for reload and accuracy, monotonic crew scatter, and deterministic actual broadside/forward/aft chase projectile checks. Crew scatter reaches 1.5× at zero crew; damage and gravity remain unchanged. Existing all-class movement and loaded emergency-floor tests pass.

Personal review: compare chain damage against crew losses; check whether the 50% maximum scatter penalty feels fair at escape range. This is provisional balance pending playtesting.
