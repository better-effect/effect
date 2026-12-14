# Amend a plan for a plan gap

<when>

- The newest marker on the issue is "plan gap".
- Or the newest marker is "conflict" or "failed check": a sweep returned the broken PR from plan review. The files of the conflict, or the cause that the failed check names, are the gap.
- Or the newest marker is an `ANSWER` to a `QUESTION` of RED or GREEN on an approved plan. The answer is the gap.

</when>

<do>

- Read the files of the <fact>tracker.markers:plan-gap</fact> marker and why the change needs them.
- When the PR has failed checks, read the log of each failed job (<action>tracker:list-pr-checks</action>), and run each failed spec on the PR head. Each failure with a cause outside the plan is one more gap of this round. Compare each failure with the list of failures that the plan already expects. When the plan already answers every failure, the return gives no gap, also when the sweep returned the PR against the rule of the file return-a-broken-pr-before-code-review.md. Make a round with a new `Base:` line, no new file block and a note in the Caveats that names the marker and why the plan already answers it. Then hand off (#3060, #255, 14 Dec).
- Recheck the plan's file anchors against the newest `origin/main`; update any that moved. Set the `Base:` line to the sha of `origin/main` that you measured on. When the plan has no `Base:` line, add it. Measure again each literal value that the plan pins, for example the count of a test or of a preset: main can move it after the Base. Correct each moved value in the plan (#1824, 14 Dec: main moved three counts).
- Add each file to the plan, with its 5W1H block.
- Search the other files of the plan for the same cause as the gap, for example the same stale pin or count. Fix each one that you find in this round.
- Add a section that `ai-sdlc/common-knowledge/planning/plan-sections.md` now requires and the plan does not have.
- For a conflict, list the conflicting files with <action>vcs:list-merge-conflicts</action>. It needs no worktree. Write in the steps how RED or GREEN resolves each conflicting file. Measure in a scratch worktree only when the resolution changes a value that the plan writes down, for example an expected count of a test. A conflict of generated files alone needs no measurement (#1538, 13 Dec). The RED head after the resolution must pass the pre-push hook: lint and typecheck of the affected projects. When the resolution renames, moves or removes an exported name, list each file that imports that name, and measure the scratch merge with the typecheck and lint targets. Round 16 of #2170 resolved a conflict with a rename and left broken imports in a tool script and a spec (13 Dec). A rename inside a RED merge commit is allowed: the red-scope check skips merge commits. Do not merge the main branch or change code in plan.
- When the gap needs stubs, list them as `ai-sdlc/common-knowledge/commands/stubs.md` says: each callable that RED stubs, each private helper that the stubs leave unused and RED deletes, and each caller that fails the type check or the lint with its current type. The stub-shape check flags only added or changed callables: a literal constant and a type declaration pass (#3122, 14 Dec).
- When you find a defect of main that the plan does not repair, file it as follow-up work, as `ai-sdlc/common-knowledge/questions/follow-up-work.md` says, and name the issue in the Caveats (#2170).
- A step that is already done on the branch, for example a feature file or a merge of main, is not a step of the new round. Remove it from the steps, and name its commit in the Caveats. That is no new plan (#2235).
- Change a criterion or a test file only when the gap needs it.
- A test file, a fixture or a snapshot that the gap changes is frozen. The frozen paths are in `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`; `fixtures/` is one of them. A frozen path is in RED scope with no `red-files` block (#358, 14 Dec). A test file that the gap changes is frozen: GREEN never edits a frozen path, and the frozen check compares each frozen path between `RED-SHA` and the head. List the edit as a RED file. RED makes it in a RED commit, and the test review freezes the tests again. Write the exact new expected values in the plan. Measure them on the GREEN commit of the branch, in a throwaway worktree.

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
- `ai-sdlc/common-knowledge/planning/files-a-plan-must-list.md`
- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/common-knowledge/pipeline/red-scope.md`
- `ai-sdlc/common-knowledge/questions/follow-up-work.md`

</knowledge>
