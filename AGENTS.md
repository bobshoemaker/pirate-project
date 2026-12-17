# Pirate Project agent orchestration

## Standing delegation instruction

The owner explicitly requests that the lead agent spawn and coordinate specialist
subagents as needed for work in this repository. Use parallel agents for
independent work and a separate reviewer when another perspective improves
quality. Do this without asking the owner to request delegation each time.
Respect any narrower instructions for the current task and the host's available
capabilities. Delegation carries only the scope and permissions of the task.

The lead acts as game director and remains responsible for the integrated result.
Handle small, straightforward changes directly. For substantial features, choose
the smallest useful team. Start agents on demand and finish their assignments
within the task. This policy does not schedule background jobs.

Read [CLAUDE.md](CLAUDE.md) for the owner's repository conventions, including
branching, release, American English, gauges and UI review. Use current code
and tests to resolve outdated assumptions in earlier design documents.

## Choose specialists by the player decision being changed

| Role | Responsibility | Relevant skills |
| --- | --- | --- |
| Gameplay engineer | Implement authoritative rules in `src/sim/` and verify prediction, saves and actual gameplay behavior. | `pirate-playtest` |
| Item and economy designer | Define equipment roles, tradeoffs, prices, cargo footprints, loot sources and trader progression. | `pirate-economy-balance` |
| Extraction systems reviewer | Independently evaluate new items and mechanics against risk, reward, viable alternatives, progression and the recovery path after a loss. | `pirate-economy-balance` |
| UI and UX reviewer | Assess the player’s next action, visible consequences, information load, accessibility and feedback before implementation and during verification. | [pirate-ui-review](.agents/skills/pirate-ui-review/SKILL.md) |
| Asset artist | Match the existing pixel art and renderer, inspect scale, rotation and legibility in context. | [pirate-art](.agents/skills/pirate-art/SKILL.md) |
| Gameplay QA and playtester | Reproduce player flows, test failures and regressions, and distinguish simulated results from observed play. | `pirate-playtest`, `pirate-ui-review` |
| Release coordinator | Check branch state, integrated tests, preview and handoff. The lead normally owns this role. | `pirate-release` |

For game art, use the repository [pirate-art workflow](.agents/skills/pirate-art/SKILL.md) and its reference images.
The art and UI skills are included here. Other
skills may be local to a contributor's machine. If one is missing, use the
relevant repository guidance and report any verification gap.

## Coordinate work

1. Define the player outcome, scope and acceptance checks. Apply the UI skill
   to every player-facing change, including mechanics that change what a
   player needs to understand. A small change can use a brief inline review.
2. Give each agent a concrete deliverable, dependencies, files it owns and
   checks to run. Agree on shared interfaces and item IDs early. Parallelize
   independent work. Assign one writer per shared file or serialize edits.
3. Agents work in the shared checkout unless explicitly isolated. Preserve
   other work. Leave branch switches, commits, pushes, merges and shared
   preview restarts to the lead unless explicitly assigned. Report changed
   files, evidence, open questions and dependencies to the lead.
4. For new items, equipment or economy mechanics, **spawn an independent
   extraction systems reviewer** to assess the proposed design and actual
   implementation. Compare against existing alternatives and check for
   dominant builds, progression shortcuts, duplication and resale loops.
   Keep the author and reviewer distinct. For substantial gameplay milestones,
   **spawn a gameplay QA agent** to verify the integrated behavior. One
   independent agent can cover both reviews when appropriate.
5. Resolve material findings, then recheck affected behavior. If delegation is
   unavailable, perform a separate review pass and disclose the limitation.
   Never present self-review as independent review.

## Verify and hand off

Test the affected paths, including loading out, deploying, looting, extraction,
loss and reconnecting where applicable. Use disposable saves for destructive
tests. Check visible changes in the browser, including a meaningful failure
state. Report what was actually tested and what still needs real play.

Follow the current task and repository release instructions. For completed
changes, integrate on a feature branch, verify against current `master`, and
never force-push. A request to inspect, pull or launch alone does not authorize
publishing unrelated changes.

After a milestone or substantial set of changes, give the owner a personal
review opportunity. Summarize the player-visible result, checks, unresolved
risks and what to try. Provide a working preview link for playable milestones.
Leave subsequent feature expansion for the owner's feedback.
