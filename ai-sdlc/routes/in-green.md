# Route: in green, by the newest marker

Route by the newest marker that is not a claim, released or trace marker: `ai-sdlc/common-knowledge/tracker/markers.md`.

A verdict that approves, with no GREEN READY marker after the newest RED READY marker, is the red review's approval of the tests. It starts green: route by the "Otherwise" line. A GREEN run had to search for this (#833, 13 Dec).

<switch>

- When it is "conflict": read `ai-sdlc/responsibilities/green/fix-a-merge-conflict.md`.
- When it is a verdict that approves, and the newest GREEN READY marker is newer than the newest RED READY marker: read `ai-sdlc/responsibilities/green/finish-a-missed-approval.md`.
- When it is "failed check" for `frozen-tests`, or "not ready" or a verdict that requests changes, and the fix needs a change to a frozen path: read `ai-sdlc/responsibilities/green/dispute-a-frozen-test.md`.
- When it is a verdict that requests changes: read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- When it is "failed check", "not ready", "queue ejected" or "merge check failed": read `ai-sdlc/responsibilities/any-stage/answer-review-findings.md`.
- Otherwise: read `ai-sdlc/routes/in-green-by-kind-of-plan.md`.

</switch>
