# Report a plan gap

<when>

- The change needs a file that the plan does not list. A frozen test that contradicts an approved criterion is such a file.
- A frozen test fails only because the plan's own change adds or changes an output that the test pins, and the plan lists that test file in neither the RED files nor the GREEN files. That is a plan gap, not a dispute: the test agrees with main, and the plan missed the file (`[CN-15]` of #1824, 14 Dec).
- The move-only split and the generator output do not cover it.
- A one-line addition under a written convention does not cover it.
- The frozen test does not fail because main changed what it reads, for example an export that main removed or renamed. That case is a dispute, not a plan gap: `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`. A GREEN run on #337 found the frozen spec importing `RuleLevel` after #3197 removed it, and had to guess (14 Dec).

</when>

<do>

- Post the <fact>tracker.markers:plan-gap</fact> marker: the files, and why the change needs them.
- Keep the branch and the PR. Convert the PR to draft. When no PR is open, for example when RED stops before it opens the draft PR, open no PR: keep the branch when you pushed it, and name in the marker that no PR is open (#2776).
- Move the issue back to plan. Release the claim.

</do>

<do-not>

- Do not edit the file without a word.

</do-not>

<then>

- Next state: plan. The plan is amended and reviewed again. The tests are frozen again. The work finishes on the same PR.
- Skip the rest of the list that sent you.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/pipeline/one-line-additions.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
