# Report a plan gap

<when>

- The item is in red or in green, and the plan is approved.
- Or the newest marker is a plan gap, and the move of its label did not land.
- The change needs a file that the plan does not list. A frozen test that contradicts an approved criterion is such a file.
- A frozen test fails only because the plan's own change adds or changes an output that the test pins, and the plan lists that test file in neither the RED files nor the GREEN files. That is a plan gap, not a dispute: the test agrees with main, and the plan missed the file (`[CN-15]`).
- The move-only split and the generator output do not cover it.
- A one-line addition under a written convention does not cover it.
- The frozen test does not fail because main changed what it reads, for example an export that main removed or renamed. A frozen test whose path or text a check of main refuses is a dispute too, also when the plan ordered it. That case is a dispute, not a plan gap: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- Or the gates of the runner refuse the push for the PR size: the plan must split the work.

</when>

<do>

- When the newest marker is already a plan gap, its marker and its draft PR are done: skip the next two lines, and add only the swap.
- Add the effect `comment` with the marker <fact>tracker.markers:plan-gap</fact>: the files, and why the change needs them.
- Keep the branch and the PR. Add the effect `convert-pr-to-draft`. When no PR is open, for example when RED stops before it opens the draft PR, open no PR: keep the branch when you pushed it, and name in the marker that no PR is open.
- Add the effect `swap-state-label` from your state to `plan`: in red with the row `red-to-plan`, in green with the row `green-plan-gap`. It is the last effect. The outcome is `handed-off` with the release reason `handoff`.
- Add no effect `push`. A commit that is not pushed stays in the worktree. Name it in the marker.

</do>

<do-not>

- Do not edit the file without a word.
- Do not file the slices of a split yourself: the plan splits the issue.

</do-not>

<then>

- Next state: plan. The plan is amended and reviewed again. The tests are frozen again. The work finishes on the same PR.
- Skip the rest of the list that sent you.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/pipeline/one-line-additions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
