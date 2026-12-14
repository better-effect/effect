# Stage record

- The stage record is the authority of the stage of an item. It is the newest stage marker in the history of the issue and its PR, by `created_at`.
- A stage marker is a hand-off marker, a verdict or an answer in the list below. Each other marker leaves the stage as it was: read the stage marker before it.
- Skip a marker that is about another issue, as `ai-sdlc/common-knowledge/tracker/markers.md` says.
- The record covers the states from plan to merge. A decision issue keeps its decide or approval label: the record does not change it.

The stage that each stage marker gives:

- <fact>tracker.markers:plan-ready</fact>: plan review.
- A plan verdict that approves: red. When the plan lists no RED files: green. When the plan concludes "not needed": no stage label, and the issue is closed as not planned.
- A plan verdict that requests changes: plan.
- <fact>tracker.markers:tests-ready</fact> or <fact>tracker.markers:dispute-accepted</fact>: red review.
- A test verdict that approves, and its `sha=` field is the `sha=` field of the newest <fact>tracker.markers:tests-ready</fact> marker: green.
- A test verdict that requests changes, or a <fact>tracker.markers:dispute</fact> marker: red.
- <fact>tracker.markers:dispute-rejected</fact>: green.
- <fact>tracker.markers:frozen-line-missing</fact>: red review while the frozen-tests line of the PR body does not name the commit in its `sha=` field. Green when the line names it.
- <fact>tracker.markers:implementation-ready</fact>: code review.
- A code verdict that approves, and its `sha=` field is the current head sha: merge.
- A code verdict that approves, and its `sha=` field is not the current head sha: code review. A new head voids the approval, also when the verdict is newer than the push.
- A code verdict that requests changes: green.
- <fact>tracker.markers:queued</fact>: merge.
- After <fact>tracker.markers:implementation-ready</fact>: <fact>tracker.markers:failed-check</fact>, <fact>tracker.markers:conflict</fact>, <fact>tracker.markers:not-ready</fact>, <fact>tracker.markers:queue-ejected</fact>, <fact>tracker.markers:merge-check-failed</fact> or <fact>tracker.markers:merge-withdrawn</fact>: green.
- An <fact>tracker.markers:answer</fact> or <fact>tracker.markers:settled</fact> marker that names a state, or a step of an author: that state, or the state of that author. One that names neither leaves the stage as it was.

When the record gives no stage:

- The history holds no stage marker, and the issue holds no stage label: the item is in the backlog.
- The history holds no stage marker, and the issue holds exactly one stage label: the label stands. A new item in plan is such an item.
- The history holds no stage marker, and the issue holds two or more stage labels: the record cannot choose between them. Do not choose one. A person reviews the item.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
