# Fix a merge conflict in red

<when>

- The issue is in the red state, and the newest marker on it is "conflict" (`MERGE CONFLICT`).

</when>

<do>

- When you are a red or green worker of the runner, do not merge. Clear the conflict as `inputs/main-conflicts.md` says, and send the files as `change`. The lines below say which text each file gets.
- Merge the main branch into the RED branch. When an earlier run left a merge in progress in the worktree, continue that merge: compare each file with both sides before you accept it.
- Resolve the conflict. Keep the tests and stubs that the approved plan names. A test file that main changed under you is yours to merge: in red, no path is frozen yet. Take the side of main for a whole file only when the branch did not change that file. In a file that both sides changed, for example a spec of the item, merge the conflicted hunks one by one: keep the cases of the branch and the changes of main. The runner runs the type check of the project before the push and sends each failure back.
- A conflict in a value that a test of the issue pins, for example a count of presets or rules: take the value of main, then add the change of the approved plan to it. Do not keep the value of the branch as it is: main can have changed the count since the branch started. Ask the director to run the spec (a `run-tests` request), and check in the report that it fails only for the reason the plan names.
- A conflict in a fixture, a digest or a snapshot that a RED test of the issue pins with a value that only the GREEN code produces: do not take the side of main. The side of main holds the value that main computes now, and the RED test then passes. Measure the value again on a throwaway GREEN, as `ai-sdlc/responsibilities/red/accept-a-test-dispute.md` says, and commit the printed value. Ask the director to run the spec, and check in the report that it fails only for the reason the plan names.
- A conflict in a generated file, for example the API report of a package (`etc/<package>.api.md`): do not join the two sides by hand. Take the side of main. The director runs the generator of the file, for example <action>build:api-report-write</action>, at the push: read its follow-up, and commit the output that it names.
- The pre-commit hook can fail on the merge commit for a file that main added, for example a new spec of main that imports a name that the approved plan adds or moves. Do not skip the hook. Put into the merge commit the smallest part of the approved plan that makes the hook pass, for example the import or the export that the plan names. Keep the rest of the plan in its own commits. Name each part that you moved, and the merge commit, in the "tests ready" marker (`RED READY`).
- Commit the merge and add the effect `push`. Write no new tests in this step.

</do>

<do-not>

- Do not rebase.
- Do not force push.
- Do not write the RED-SHA line.

</do-not>

<then>

- No test of the issue is on the branch yet: `ai-sdlc/responsibilities/red/actualize-the-plan.md`.
- Each test of the approved plan is on the branch already, for example from an earlier RED READY: write no tests again. Prove them on the merged branch: `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`.
- Otherwise: `ai-sdlc/routes/in-red-by-kind-of-plan.md`, to finish the tests on the merged branch.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
