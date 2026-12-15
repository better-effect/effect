# Freeze the tests

<when>

- You approved the tests, or the newest stage marker is a <fact>tracker.markers:frozen-line-missing</fact> marker.
- The newest stage marker is a test verdict that approves the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker, and the issue is still in red review. Take the commit of that verdict, and post no second verdict.

</when>

<contract>

- changes:
  - pr-body-line: <fact>tracker.markers:tests-frozen-a-line-in-the-pr-body</fact>.
  - label: the stage label, as the row `tests-approve` or `frozen-line-restore` says.
- outputs: pr-body-line <fact>tracker.markers:tests-frozen-a-line-in-the-pr-body</fact>, with the frozen commit: the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker that the approving verdict names. GREEN reads it as the frozen commit.
- retry: read-back: the PR body and the labels of the issue.

</contract>

<do>

- The commit is the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker that you reviewed: the last RED commit. This holds also when GREEN commits of an earlier round come before it on the branch (a repair after a dispute), and when the branch holds two RED commits (a test repair). It is not the branch head when GREEN commits follow it.
- After a <fact>tracker.markers:frozen-line-missing</fact> marker, the commit is the `sha=` field of that marker. Check first that the approving test verdict that it links names the same commit, and that this commit is the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker. When one of them differs, write no line: review the tests as usual.
- Write the "tests frozen" line with the commit in the PR body with <action>tracker:edit-pr-body</action>. Replace an older line.
- After a <fact>tracker.markers:frozen-line-missing</fact> marker: move the issue back to the stage of the newest stage marker before that marker (`ai-sdlc/common-knowledge/tracker/stage-record.md`), for example code review or merge, with <action>tracker:swap-state-label</action>, and read the labels back.
- Otherwise move the issue to green: swap `stage:red-review` to `stage:green` with <action>tracker:swap-state-label</action>, and read the labels back. When the issue holds `stage:red` in place of `stage:red-review` (the RED hand-off missed its swap), swap `stage:red` to `stage:green`. When the labels then hold `stage:green` and another stage label (for example `stage:red`), remove the other stage label, and read the labels back. One stage label stays: `stage:green`.
- Release the claim.

</do>

<do-not>

- Do not write this line in any other responsibility. Only the test review writes it.

</do-not>

<then>

- Next state: green. The frozen paths are locked to that commit.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`
- `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`

</knowledge>
