# Gameplay art review

The [frigate and floating loot](floating-loot.jpg), [island at sea](cay-live.jpg) and
[shipyard coast](harbor-live.jpg) are 1280 × 720 browser captures of the integrated renderer.
Use them alongside the [art workflow](../../../.agents/skills/pirate-art/SKILL.md).
The water, lighting and wind change over time. Compare readability at a similar scale.

## Reproduce

Start the disposable server in the art workflow. Add `&debug` to the review URL.
Pack shot, sail to Île Sainte-Marie, steer with A/D and set sail with W. Use B to
switch to the frigate and place floating loot ahead. At speed the search prompt
should tell the captain to slow down. Use G to inspect islands with the free camera.
Return to the shipyard after extraction and check the portrait in Inventory.

## Observed

- Used an isolated SeaReview profile. Sailed the beginner boat, switched to a frigate
  with debug tools, turned at full sail, inspected salvage and an island, extracted
  through the Indian Ocean exit and opened the shipyard inventory. No browser warnings
  or errors appeared in the checked logs.
- All 408 tests passed. Rebuilding all 12 classes, scenery and flotsam twice produced
  the same asset diff. The manifest changed only the heights and atlas columns of three islands.
- No performance benchmark, combat encounter or exhaustive browser pass across all climates.
  The inventory condition panel overlaps part of the frigate at this window size.
