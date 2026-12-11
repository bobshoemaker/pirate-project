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

## Write in American English

Standing instruction from the repo owner: everything players read in the game is in
American English (color, harbor, armor, defense, gray, favor, center, burned,
toward), and so is anything new you write: in-game text, the README, comments and
commit messages. Leave existing identifiers alone where renaming would break
something (save data, event names, element ids, asset names such as
`amb_harbour`); only the words a player sees must change.

## The project

See `README.md`: how to run it (`npm install && npm start`, or serve the folder
for offline play), the controls, and how the code is laid out. The simulation
in `src/sim/` is shared by the Node server and the browser, so game rules
belong there, not in `src/main.js`.
