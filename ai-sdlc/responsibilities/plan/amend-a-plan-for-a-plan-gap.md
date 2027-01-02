# Amend a plan for a plan gap

<when>

- The newest marker on the issue is "plan gap".
- Or the newest marker is "conflict" or "failed check": a sweep returned the broken PR from plan review. The files of the conflict, or the cause that the failed check names, are the gap.
- Or the newest marker is an `ANSWER` to a `QUESTION` of RED or GREEN on an approved plan. The answer is the gap.

</when>

<do>

- Read the files of the <fact>tracker.markers:plan-gap</fact> marker and why the change needs them.
- When the PR has failed checks, read the failed checks in `inputs/pr-checks.json` and the log of each in `inputs/failed-logs/`. For a failed spec, ask the director for a run on the PR head with a `run-tests` request and `base` `issue-branch`, and read the report. Each failure with a cause outside the plan is one more gap of this round. Compare each failure with the list of failures that the plan already expects. When the plan already answers every failure, the return gives no gap, also when the sweep returned the PR against the rule of the file return-a-broken-pr-before-code-review.md. Make a round with a new `Base:` line, no new file block and a note in the Caveats that names the marker and why the plan already answers it. Then hand off.
- Refresh the plan against the newest main, as `ai-sdlc/responsibilities/plan/answer-plan-findings.md` says for the files of `inputs/plan-base-check.txt`. Set the `Base:` line to the sha of `origin/main` that you measured on. When the plan has no `Base:` line, add it. Read again each literal value that a step writes, for example the count of a test or of a preset: main can move it after the Base. For a value that a spec prints, ask the director for the run with a `run-tests` request and `base` `origin/main`. Correct each moved value in the plan (main moved three counts).
- Add each file to the plan, with its 5W1H block.
- Write each change of this round into the plan text itself, and replace the old text. Add no section for the round, and remove each "Round <n> changes" section that an earlier round left. Say in the plan ready comment, below its marker, what this round changed and why. When a removed section holds a detail that no comment holds, put that detail there too.
- A planned file that main moved is no question. Write the old and the new path in the plan, and measure the changed files again.
- Search the other files of the plan for the same cause as the gap, for example the same stale pin or count. Fix each one that you find in this round.
- Add a section that `ai-sdlc/common-knowledge/planning/plan-sections.md` now requires and the plan does not have.
- For a conflict, ask for a `scratch-worktree` with the base `issue-branch-merged-with-main`: a merge that stops names the conflicting files. Write in the steps how RED or GREEN resolves each conflicting file. Ask the director for a measurement (a `run-tests` request with `base` `issue-branch-merged-with-main`) only when the resolution changes a value that the plan writes down, for example an expected count of a test. A conflict of generated files alone needs no measurement. The RED head after the resolution must pass the pre-push hook: lint and typecheck of the affected projects. When the resolution renames, moves or removes an exported name, list each file that imports that name. The runner runs the typecheck and lint targets at the push and sends each failure back. A rename inside a RED merge commit is allowed: the red-scope check skips merge commits. Do not merge the main branch or change code in plan.
- When the gap needs stubs, list them as `ai-sdlc/repository/knowledge/stubs.md` says: each callable that RED stubs, each private helper that the stubs leave unused and RED deletes, each type that takes the old shape and the new shape, and each caller that still fails the type check or the lint. The stub-shape check flags only added or changed callables: a literal constant and a type declaration pass.
- When you find a defect of main that the plan does not repair, file it as follow-up work, as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says, and name the issue in the Caveats.
- A step that is already done on the branch, for example a feature file or a merge of main, is not a step of the new round. Remove it from the steps, and name its commit in the Caveats. That is no new plan.
- Change a criterion or a test file only when the gap needs it.
- A test file, a fixture or a snapshot that the gap changes is frozen. The frozen paths are in `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`; `fixtures/` is one of them. A frozen path is in RED scope with no `red-files` block. A test file that the gap changes is frozen: GREEN never edits a frozen path. List the edit as a RED file. RED makes it in a RED commit, and the test review freezes the tests again. Write the exact new expected values in the plan. Measure them on the GREEN commit of the branch, in a scratch worktree: ask for one with the outcome `needs-input` and the request `scratch-worktree` with the base `issue-branch`.

</do>

<do-not>

- Do not write the plan again from the start.
- Do not close the PR or delete its branch. The work finishes on the same PR.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/repository/knowledge/planning.md`
- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/questions/follow-up-work.md`

</knowledge>
