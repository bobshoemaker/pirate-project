---
name: pirate-ui-review
description: Design and review player-facing pirate-project features for clarity, progressive disclosure, readable feedback and usable controls. Apply before implementing a new player interaction and before declaring it complete, including mechanics changes that alter what players must understand.
---

# Pirate UI clarity review

Make the player's next decision understandable without flattening the game's depth. This skill is a design and usability reviewer, not an aesthetic redesign mandate or a background agent. Apply it to the changed flow; avoid unrelated redesigns. For backend-only changes, briefly assess whether player-visible behavior changes and skip visual review if it does not.

Read current repository instructions and relevant live UI. Older screenshots may no longer describe the interface. The supporting [principles and sources](references/principles.md) distinguish established guidance from project-specific choices. Read it when designing a feature or resolving a disputed recommendation.

## Before implementation

Write a short interaction brief, in working notes or the feature document:

- **Intent:** what the player is trying to do, and whether this happens safely at home or under pressure at sea.
- **Primary action:** what they can do next and what the action costs or risks.
- **Information layers:** what stays visible, what appears when relevant or selected, and what lives in optional details.
- **Feedback:** how success, waiting, failure and recovery are communicated.

For a small change this can be a few sentences. No permission round-trip is required solely to complete this review.

## Review principles

1. **Prioritize the present decision.** A screen should have a clear purpose and visual hierarchy. Keep urgent combat information readable at a glance; let the hideout support deliberate comparison. Do not give every stat and button equal emphasis.
2. **Disclose depth progressively.** Put frequent, essential information first, selected-item details next, and formulas or rare options in a clearly labeled detail view. Never hide a price, imminent danger, ammo shortage, irreversible consequence or prerequisite needed to make the current decision. Avoid burying a common action under repeated expansion.
3. **Make actions recognizable.** Controls should look interactive and use specific verbs: Buy, Equip, Store, Search, Extract. Familiar icons can reinforce labels; novel icons need names. Provide selection, hover and focus states, and show valid drop targets. Do not rely on color or memorized shortcuts alone.
4. **Show consequences and state.** A purchase should show its price and destination; equipment should show what it replaces. Give prompt visible feedback for pending/success/failure, without flooding the screen with toasts. Persistent problems need persistent contextual cues. The live game continuing behind a menu must be understandable.
5. **Explain blockers where they occur.** Disabled controls need a discoverable reason and next step: not enough gold, incompatible ammo, full hold, trader tier, or combat restriction. An unexplained gray button is not sufficient. Support empty, loading, locked, depleted and disconnected states where relevant.
6. **Preserve player control.** Menus need consistent back/close behavior and sensible focus restoration. Do not hijack ship controls while a field or dialog is active. On the desktop interface, core inventory and purchase actions need a non-drag click or keyboard path, with keyboard access to actionable controls. Do not require a new controller or mobile input mode unless that platform is in scope. Make reversible everyday actions quick; use confirmation or recovery when a mistake is irreversible or would consume a substantial share of the player's resources; keep routine reversible actions free of repeated prompts.
7. **Reduce memory and arithmetic.** Compare an item to the actual current fit on the selected ship. Label units, ammo compatibility, weight and cargo footprint; identify whether a percentage is relative to standard equipment, current capability or a modifier. Explain an important tradeoff in plain language before presenting advanced math. Preserve grid position, selection, scroll and expanded state through ordinary updates where possible.
8. **Protect legibility.** Check small windows, dense inventories, long names and reasonable zoom/text scaling. Labels must not clip or sit unreadably over moving water. Critical information needs adequate contrast and a text/shape cue as well as color. Decorative pirate styling must not obscure actions or numbers. Use readable text and meaningful accessible names; do not claim accessibility compliance from a screenshot alone.
9. **Hold the layout still.** Changing a value must not move the controls around it. A line that only sometimes applies (a note, a warning, an error, an extra total) keeps its room when it has nothing to say: reserve the space, or change the words in a row that is always there, instead of adding and removing rows. Numbers that change sit in a fixed column, so the text beside them does not shift as digits come and go. A button the player is about to press must be where it was a moment ago. Where reserving room is not practical (a long list, a rare multi-line message), let the change happen below the controls or inside a scrolling area, not above the button in use.
10. **Keep a consistent visual and interaction language.** Follow the repository's American English, gauge, icon, card and control conventions. Use existing components before adding a new visual pattern. The boat preview shows hull, sails and crew; detailed stats belong in a separate readable view, not over the ship as a permanent text wall. Respect subsequent user changes to this arrangement.
11. **Teach in context and verify with players.** Explain a new mechanic when it becomes relevant, with a concise cue and optional help. A first-time player should be able to find the next action without the developer narrating. Expert shortcuts should speed up learned flows. Treat this as a testable design goal, not a universal time or click-count rule.

## Game-specific checks

Choose only affected flows:

| Flow | Essential upfront | Contextual or optional |
| --- | --- | --- |
| Fit a ship | active vessel, hull/sails/crew, compatible stations, hold/weight limits | selected gear's role, comparison, detailed combat/handling stats |
| Buy/sell | trader, price, affordability, selected quantity and destination | tier progression, item detail, delivery requirements |
| Fire | selected compatible ammo, stock, reload readiness and aiming feedback | ballistics, armor math, full weapon comparison |
| Search/loot | target, progress, revealed/empty state, what fits, transfer result | item valuation and detailed comparison |
| Extract/death | eligibility, exposed possessions, actual outcome and next action | detailed raid accounting and progression |

Check that the UI reflects authoritative behavior, including actual ammo consumption and fitting restrictions. A clear-looking but incorrect number is a gameplay defect. Do not expose loot that gameplay intentionally conceals before searching; clarity means explaining the search state, not removing intended uncertainty.

## Verify and report

For a proposal-only review, evaluate the interaction brief and label the result as design review; defer runtime verification until an implementation exists. For an implementation, use the available approved browser tools and current documentation. Find supported viewport targets in project docs or existing UI tests. If none are defined, use the current viewport and one narrower desktop viewport as exploratory checks and record their dimensions; do not claim formal responsive coverage. Walk the changed flow at those sizes where layout could break. Check mouse/keyboard behavior appropriate to the feature, opening/closing, one meaningful failure state, and return to gameplay. Keep destructive tests in a disposable profile. Capture evidence when UI changed; report unavailable interactions honestly.

Classify findings by player impact:
- **Blocking:** player cannot complete a core action, information is materially false, or an unclear action causes unintended loss.
- **Major:** action or consequence is hard to discover; essential information clips or disappears; feedback is missing.
- **Minor:** redundant copy, weak grouping, avoidable extra steps or nonessential polish.

Fix in-scope blocking/major issues before calling an implemented feature ready. For review-only requests, report findings rather than changing the game. Do not invent a numerical usability score or treat the checklist as proof of player comprehension. A concise handoff names the changed flow, checks actually performed, unresolved issues and the specific question for the user's milestone playtest. Do not require a separate user approval just for this checklist.
