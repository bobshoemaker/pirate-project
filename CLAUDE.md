# Notes for Claude sessions

## Work on a branch of your own, then merge it into `master`

Standing instructions from the repo owner:

- **`master` is the default branch.** It used to be called
  `claude/sweet-mccarthy-xoef6b`; that name is gone, so don't push to it or
  recreate it, even if your session's setup names it as your branch.
- **Never commit straight onto `master`.** Every change is made on a separate
  branch of its own, started from the latest `master`, for example
  `claude/<short-topic>` (or the working branch your session was given, if it
  is not `master` or the old name).
- **Upon completing changes, always merge that branch into `master`.**

When a piece of work is finished and tested:

1. Commit it on your own branch and push that branch.
2. Fetch `master` and merge it into your branch. Resolve conflicts so that both
   sides' features keep working, then test again (`npm test`, and the game in a
   browser if you changed what it looks like).
3. Merge your branch into `master` and push `master`. The owner has given
   standing permission for this push. If the push is rejected because `master`
   moved, fetch, merge again, re-test and retry. Never force-push `master`.
4. Tell the user what was merged.

For the next piece of work, start a new branch from the latest `master` rather
than going on with an old one.

More than one Claude session works on this repository at the same time, so
expect `master` to have moved since you started.

## Keep the chat's title on what it is doing

Standing instruction from the repo owner: when a session starts making changes,
rename the chat (the session's title) to say what it is working on, and rename
it again when the work moves on to something else.

## Write in American English

Standing instruction from the repo owner: everything players read in the game is in
American English (color, harbor, armor, defense, gray, favor, center, burned,
toward), and so is anything new you write: in-game text, the README, comments and
commit messages. Leave existing identifiers alone where renaming would break
something (save data, event names, element ids, asset names such as
`amb_harbour`); only the words a player sees must change.

Standing instruction from the repo owner: write what players read in plain,
everyday words a new player understands at once. Avoid sailing or period jargon
and British phrasing ("carry a ship", "merchantman", "sack", "press gang",
"fence", "strike her colors", "get out of a voyage"): say "capture a ship by
boarding it", "merchant ship", "raid", "surrender", "return home from a voyage".
A pirate flavor is welcome in names and item descriptions, never at the cost of
saying clearly what to do.

## The project

See `README.md`: how to run it (`npm install && npm start`, or serve the folder
for offline play), the controls, and how the code is laid out. The simulation
in `src/sim/` is shared by the Node server and the browser, so game rules
belong there, not in `src/main.js`.

## Keep to the art style

For game art, use `/pirate-art` or open the [shared art workflow](.agents/skills/pirate-art/SKILL.md)
directly. It includes the approved visual references, generator commands, asset checks and a voyage
playtest. Keep changes to the workflow in that shared folder. The [Claude entry point](.claude/skills/pirate-art/SKILL.md)
points there so Claude and other agents use the same instructions.

Standing instruction from the repo owner: new or changed art follows
[the art style guide](docs/ART_STYLE.md). In short, things are voxel models built in code by the tools in `tools/`
(lit from the upper left in flat steps, outlined in dark ink, in the shared material palettes), every item has a model
of its own, and the HUD is the chart's parchment, inks and gilt. Read the guide before making or changing any art.

## Every bar is a gauge

Standing instruction from the repo owner: every progress or meter bar in the
game (health, reload, loot search, the split slider, standing, boarding,
timers, anything new) uses the one gauge look. That is a thin ornate gold rim
(the nine-slice sprite `gaugeURL()` in `src/client/gilt.js`, set as the CSS
variable `--gauge` by `src/main.js`) around a dark recess (`--gaugeRecess`),
filled with red (`--gaugeFill`). Give a new bar the class `bar` (or `gauge`)
with an `<i>` child for the fill, add `thin` for a slimmer one, and it picks up
the shared rules in `index.html`. Don't give bars their own borders, stripes or
colors. Use another fill color only where the color itself is the information,
and keep it inside the gold rim: your side vs. theirs when boarding, better vs.
worse in the ledger's stats comparison, the prize crew's mood, the wounded on the crew gauge. The one exception is the status icons over the
ships at sea (`src/client/status.js`): the owner asked for them round, each in a ring made like the gauges' gold rim (lit at
the top left, shaded at the bottom right, ink round it) but green for a buff and red for a nerf, that drains as its
time runs out. Keep them that way, and keep their pictures sober: plain objects, no faces or jokes.

## Review player-facing changes for UI clarity

For every new player-facing feature or change, apply
[the pirate UI review skill](.agents/skills/pirate-ui-review/SKILL.md) before
implementation and when verifying the result. This also applies when a gameplay
rule changes what players need to understand. Keep essential actions, costs,
risks and feedback clear; reveal advanced details on demand; follow existing
visual conventions and avoid upfront information overload. Hold layouts still: a line that only
sometimes applies keeps its room when it has nothing to say, so changing a value never moves the controls around it. Match review depth
to the change, and assess backend-only work for UI impact rather than requiring
unrelated visual changes. Report unresolved usability issues at the milestone
handoff so the owner can review them personally.
