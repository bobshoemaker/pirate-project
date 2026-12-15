# Basis for the UI review

Reviewed December 14, 2026. These are usability heuristics and accessibility guidance, not a claim of formal certification or proof of fun. The pirate-specific application is our design judgment and should be tested with players.

- [Nielsen Norman Group: Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/). Introduce common decisions first and expose advanced information on request. In this game: main ship condition stays visible; detailed statistics are discoverable separately. Costs and danger remain visible when needed for the decision.
- [Nielsen Norman Group: Visibility of System Status](https://www.nngroup.com/articles/visibility-system-status/). Communicate state and changes so users understand the outcome of their actions. In this game: purchase destination, ammo readiness, search progress and failed transfers should be legible without guessing.
- [Game Accessibility Guidelines: Indicate interactive elements](https://gameaccessibilityguidelines.com/give-a-clear-indication-that-interactive-elements-are-interactive/). Use consistent visual signifiers to distinguish actionable objects and controls. In this game: clear slots, selected items, valid drop targets and labeled actions.
- [Microsoft Xbox Accessibility Guideline 112: UI navigation](https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/112). Consistent navigation and predictable focus help players operate menus. Apply to inventory panels, trade menus and returning to gameplay. This Microsoft Learn page is archived and points to docs.xbox.com for updates; consult current official guidance before a formal accessibility audit.
- [Microsoft Xbox Accessibility Guideline 101: Text display](https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/101). Readable text and configurable presentation matter across menus and HUD. In this game: check text over moving scenery, small-window layouts, numeric readability and long item names. This page is also archived; do not infer current certification requirements from it.

## Specific decisions for this project

The game combines time-sensitive combat and slower hideout decisions. Information density should reflect that context. Complex equipment remains available, but its presentation should start with role and tradeoff before technical detail. Ambiguity about treasure is part of exploration; ambiguity about how a button works is usually not. Avoid solving clutter by hiding required choices or solving discoverability by adding permanent explanatory paragraphs everywhere.

Use the existing ornate gauge system and other repository conventions. Visible feedback can be brief and local; interruptive dialogs should be reserved for consequences that justify them. No fixed maximum number of buttons, universal font size, or invented click-count target is established by this skill. Validate at actual supported viewports and with the real task.
