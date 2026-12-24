# Route: in green, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

A verdict that approves, with no GREEN READY marker after the newest RED READY marker, is the red review's approval of the tests. It starts green: route by the "Otherwise" line. The red review verdicts are comments on the PR, not on the issue and not formal reviews of the tracker: read the comments of both in `inputs/issue-comments.json` and `inputs/pr-comments.json`, and route by the newest marker of the two. A comment `VERDICT: APPROVED` on the PR is the approval.

Green starts only after an approval of the tests. An approved plan with no RED test files counts as the approval of the unchanged tests: GREEN may start with no RED READY marker and no test verdict. Any other item in green without an approval is stopped before this route: `ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`.

A <fact>tracker.markers:conflict</fact> marker stays in force until a push that merges main comes after it. A newer verdict does not end it. When the newest marker is a verdict, and a conflict marker came after the newest push of the branch, read `mergeState` in `inputs/pr.json`. `DIRTY`: route by "conflict".

The work branch holds the whole change of the plan when an earlier GREEN round committed each GREEN file of the plan: compare <action>vcs:files-changed-on-branch</action> with the GREEN files of the plan.

When the newest marker is a "failed check" marker, read `mergeState` in `inputs/pr.json` too. `DIRTY`: route by "conflict" first. The merge of main runs the checks again.

A <fact>tracker.markers:merge-withdrawn</fact> marker sends an item from merge back to green. Its reason names the failed merge-ready checks. Route by the reason: a conflict goes to the conflict line, each other reason to the line of review findings.

<switch>

- When it is "conflict", or "merge withdrawn" with a reason that names a conflict: read `ai-sdlc/responsibilities/green/fix-a-merge-conflict.md`.
- When it is a verdict that approves, and the newest GREEN READY marker is newer than the newest RED READY marker: read `ai-sdlc/responsibilities/green/finish-a-missed-approval.md`.
- When it is "green ready", and its `sha=` is the head of the PR: the hand-off missed its label swap. Write no code. Read `ai-sdlc/responsibilities/green/finish-a-missed-approval.md`.
- When it is "not ready" or a verdict that requests changes, and the fix needs a change to a frozen path: read `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- When it is a verdict that requests changes: read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- When it is `SETTLED` and the step that it names changes the approved plan: the move back to plan was missed. Write no code. Read `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.
- When it is "failed check", "not ready", "queue ejected", "merge check failed" or "merge withdrawn": read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- Otherwise: read `ai-sdlc/routes/in-green-by-kind-of-plan.md`.

</switch>
