# Stage record

- The stage record is the authority of the stage of an item. It is the newest stage marker in the history of the issue and its PR, by `created_at`.
- The stage label is its copy. The label decides the pick and the route. A route never moves the label to the record. The heal pass compares the two and notes each difference as a proposed repair. A move that the transition table lists under its known differences is no difference.
- A stage marker is a hand-off marker, a verdict or an answer in the list below. Each other marker leaves the stage as it was: read the stage marker before it.
- Skip a marker that is about another issue, as `ai-sdlc/common-knowledge/tracker/markers.md` says.
- The record covers the states from plan to merge. A decision issue keeps its decide or approval label: the record does not change it.

The stage that each stage marker gives:

- <fact>tracker.markers:plan-ready</fact>: plan review.
- A plan verdict that approves: red. When the plan lists no RED files: green. When the plan concludes "not needed": no stage label, and the issue is closed as not planned. After a <fact>tracker.markers:verified</fact> marker: no stage label, and the issue is closed as completed.
- <fact>tracker.markers:verified</fact>: plan review.
- <fact>tracker.markers:plan-gap</fact> or <fact>tracker.markers:lint-plan-gap</fact>: plan.
- <fact>tracker.markers:tests-ready</fact> or <fact>tracker.markers:dispute-accepted</fact>: red review.
- A test verdict that approves, and its `sha=` field is the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker: green.
- A test verdict that approves another commit: red review.
- A <fact>tracker.markers:dispute</fact> marker: red.
- <fact>tracker.markers:dispute-rejected</fact>: green.
- <fact>tracker.markers:frozen-line-missing</fact>: red review while the tests-frozen line of the PR body does not name the commit in its `sha=` field. When the line names it: the stage of the newest stage marker before the <fact>tracker.markers:frozen-line-missing</fact> marker.
- <fact>tracker.markers:tests-carried</fact>: red review.
- <fact>tracker.markers:implementation-ready</fact>: code review.
- A code verdict that approves, and its `sha=` field is the current head sha: merge.
- A code verdict that approves, and its `sha=` field is not the current head sha: code review. A new head voids the approval, also when the verdict is newer than the push.
- A verdict that requests changes, in any review: the state of its author (plan, red or green). A <fact>tracker.markers:plan-gap</fact> marker after it gives plan. `ai-sdlc/responsibilities/any-stage/request-changes.md` can also send the item to an earlier review: the record cannot see that move. The label is then right, and the heal pass notes the difference only.
- <fact>tracker.markers:queued</fact>: merge.
- Before <fact>tracker.markers:implementation-ready</fact>: <fact>tracker.markers:conflict</fact> after a <fact>tracker.markers:tests-ready</fact> marker that is newer than the newest <fact>tracker.markers:plan-ready</fact> marker gives red. <fact>tracker.markers:failed-check</fact> or <fact>tracker.markers:conflict</fact> with no tests-ready marker gives plan. This is the return of a broken PR by the sweep.
- After <fact>tracker.markers:implementation-ready</fact>: <fact>tracker.markers:failed-check</fact>, <fact>tracker.markers:conflict</fact>, <fact>tracker.markers:not-ready</fact>, <fact>tracker.markers:queue-ejected</fact>, <fact>tracker.markers:merge-check-failed</fact>: green.
- <fact>tracker.markers:merge-withdrawn</fact>: code review when the head is not the commit of the newest approving code verdict. Green otherwise.
- An <fact>tracker.markers:answer</fact> or <fact>tracker.markers:settled</fact> marker that names a state, or a step of an author: that state, or the state of that author. One that names neither leaves the stage as it was.

When the record gives no stage:

- The history holds no stage marker, and the issue holds no stage label: the item is in the backlog.
- The history holds no stage marker, and the issue holds exactly one stage label: the label stands. A new item in plan is such an item.
- The history holds no stage marker, and the issue holds two or more stage labels: the record cannot choose between them. Do not choose one. A person reviews the item.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
