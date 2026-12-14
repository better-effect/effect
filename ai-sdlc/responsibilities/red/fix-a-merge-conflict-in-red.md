# Fix a merge conflict in red

<when>

- The issue is in the red state, and the newest marker on it is "conflict" (`MERGE CONFLICT`).

</when>

<do>

- Merge the main branch into the RED branch. When an earlier run left a merge in progress in the worktree, continue that merge: compare each file with both sides before you accept it.
- Resolve the conflict. Keep the tests and stubs that the approved plan names. A test file that main changed under you is yours to merge: in red, no path is frozen yet.
- A conflict in a value that a test of the issue pins, for example a count of presets or rules: take the value of main, then add the change of the approved plan to it. Do not keep the value of the branch as it is: main can have changed the count since the branch started. A run took the branch side of two counts with no rule to follow (#318, 14 Dec). Run the spec, and check that it fails only for the reason the plan names.
- Commit the merge and push. Write no new tests in this step.

</do>

<do-not>

- Do not rebase.
- Do not force push.
- Do not write the RED-SHA line.

</do-not>

<then>

- No test of the issue is on the branch yet: `ai-sdlc/responsibilities/red/actualize-the-plan.md`.
- Otherwise: `ai-sdlc/routes/in-red-by-kind-of-plan.md`, to finish the tests on the merged branch.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
