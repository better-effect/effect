# Fix a merge conflict in red

<when>

- The issue is in the red state, and the newest marker on it is "conflict" (`MERGE CONFLICT`).

</when>

<do>

- The director merges the main branch into the RED branch before your run. You run no version control command: you do not merge, you do not commit and you do not abort. When the merge has conflicts, the director leaves it in progress in your worktree. The input `merge-in-progress.md` of your order lists each conflicted file. A follow-up of a gate can list conflicted files too.
- Open each listed file. A conflict is between the lines `<<<<<<<` and `>>>>>>>`. The part above `=======` is the side of the branch. The part below it is the side of main. Compare both sides before you accept one.
- Resolve the conflict with your file tools. Edit the file so that it holds the right content, and remove every marker line. Keep the tests and stubs that the approved plan names. A test file that main changed under you is yours to merge: in red, no path is frozen yet. Take the side of main for a whole file only when the branch did not change that file. In a file that both sides changed, for example a spec of the item, merge the conflicted hunks one by one: keep the cases of the branch and the changes of main. The runner runs the type check of the project before the push and sends each failure back.
- A conflict in a value that a test of the issue pins, for example a count of presets or rules: take the value of main, then add the change of the approved plan to it. Do not keep the value of the branch as it is: main can have changed the count since the branch started. Ask the director to run the spec (a `run-tests` request), and check in the report that it fails only for the reason the plan names.
- A conflict in a fixture, a digest or a snapshot that a RED test of the issue pins with a value that only the GREEN code produces: do not take the side of main. The side of main holds the value that main computes now, and the RED test then passes. Measure the value again on a throwaway GREEN, as `ai-sdlc/responsibilities/red/accept-a-test-dispute.md` says, and write the printed value into the file. Ask the director to run the spec, and check in the report that it fails only for the reason the plan names.
- A conflict in a generated file, for example the API report of a package (`etc/<package>.api.md`): do not join the two sides by hand. Keep the side of main in each conflict of the file. The director runs the generator of the file, for example <action>build:api-report-write</action>, at the push: read its follow-up, and write the output that it names.
- A file that one side deleted holds no marker. Keep the file, or name it in `remove` of `change`.
- The director concludes the merge commit with no hook. A gate can then fail for a file that main added, for example a new spec of main that imports a name that the approved plan adds or moves. Put into the same change the smallest part of the approved plan that makes the gate pass, for example the import or the export that the plan names. Name each part that you moved in the "tests ready" marker (`RED READY`).
- Send `change` with `base` and `message`, and add the effect `push`. The director checks that no marker line is left, stages the files and concludes the merge commit. A file that still holds a marker gets a follow-up, and the director pushes nothing. Write no new tests in this step.
- Say in the result which files you resolved, and which side or which mix each file now holds.

</do>

<do-not>

- Do not try to run a version control command. The director never rebases and never force pushes.
- Do not leave a marker line in a file.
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
