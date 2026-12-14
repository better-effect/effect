# Route: in green, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

A verdict that approves, with no GREEN READY marker after the newest RED READY marker, is the red review's approval of the tests. It starts green: route by the "Otherwise" line. A GREEN run had to search for this (#833, 13 Dec). The red review verdicts are comments on the PR, not on the issue and not formal reviews of the tracker: read the comments of both, on all pages, with <action>tracker:read-issue</action> and <action>tracker:read-pr</action>, and route by the newest marker of the two. A comment `VERDICT: APPROVED` on the PR is the approval. Two GREEN runs guessed this on #3165 and #1158 (14 Dec).

Green starts only after an approval of the tests. When no verdict that approves came after the newest RED READY marker, and no GREEN READY marker came after it, the green label is wrong: do not start green, and do not route. Move the issue to the state that its newest marker asks for (<fact>tracker.labels:swap</fact>): red review when the newest marker is RED READY, red when it is a verdict that requests changes or a `SETTLED` marker that waits for the RED author. Name the marker in a comment, and release the claim with the reason `handoff`. Three runs took #914 in green with no approval of its tests: one stopped, one skipped it, and one claimed it to implement (14 Dec).

A <fact>tracker.markers:conflict</fact> marker stays in force until a push that merges main comes after it. A newer verdict does not end it. When the newest marker is a verdict, and a conflict marker came after the newest push of the branch, read <action>tracker:pr-merge-state</action>. `DIRTY`: route by "conflict". A GREEN run on #2277 routed by a newer approval and found the conflict only at its merge of main (14 Dec).

The work branch holds the whole change of the plan when an earlier GREEN round committed each GREEN file of the plan: compare <action>vcs:files-changed-on-branch</action> with the GREEN files of the plan. A GREEN run on #677 had to read the branch log for it (14 Dec).

A <fact>tracker.markers:merge-withdrawn</fact> marker sends an item from merge back to green. Its reason names the failed merge-ready checks. Route by the reason: a conflict goes to the conflict line, each other reason to the line of review findings. A GREEN run on #3058 found no line for it and took the conflict line by a guess (14 Dec).

<switch>

- When it is "conflict", or "merge withdrawn" with a reason that names a conflict: read `ai-sdlc/responsibilities/green/fix-a-merge-conflict.md`.
- When it is a verdict that approves, and the newest GREEN READY marker is newer than the newest RED READY marker: read `ai-sdlc/responsibilities/green/finish-a-missed-approval.md`.
- When it is "failed check" for `frozen-tests`, or "not ready" or a verdict that requests changes, and the fix needs a change to a frozen path: read `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- When it is a verdict that requests changes: read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- When it is "failed check", "not ready", "queue ejected", "merge check failed" or "merge withdrawn": read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- Otherwise: read `ai-sdlc/routes/in-green-by-kind-of-plan.md`.

</switch>
