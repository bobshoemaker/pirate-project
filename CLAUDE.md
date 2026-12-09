# Notes for Claude sessions

## Always merge when a change is done

Standing instruction from the repo owner: **upon completing changes, always merge.**

When a piece of work is finished and tested:

1. Commit it on your working branch and push that branch.
2. Fetch the default branch (check which it is with
   `gh api repos/bobshoemaker/pirate-project --jq .default_branch`; it was
   `claude/sweet-mccarthy-xoef6b` when this was written) and merge it into your
   working branch. Resolve conflicts so that both sides' features keep working,
   then test again.
3. Merge your working branch into the default branch and push the default
   branch. The owner has given standing permission for this push. If the push
   is rejected because the default branch moved, fetch, merge again, re-test
   and retry. Never force-push it.
4. Tell the user what was merged.

More than one Claude session works on this repository at the same time, so
expect the default branch to have moved since you started.

## The project

See `README.md`: how to run it (`npm install && npm start`, or serve the folder
for offline play), the controls, and how the code is laid out. The simulation
in `src/sim/` is shared by the Node server and the browser, so game rules
belong there, not in `src/main.js`.
