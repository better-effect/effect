# Route: by the state of the item

The runner takes this route from data. A session reads it only when its order names it.

<switch>

- When the issue waits on a person: go back to your task.
- When the issue is in decide and holds no other stage label: read `ai-sdlc/responsibilities/decide/pick-an-option.md`.
- When the newest marker is a <fact>tracker.markers:question</fact> marker with no `ANSWER` after it: the asker missed the label. Add the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>, do not work the item, end with the outcome `blocked` with the release reason `blocked` and a `cause`, and go back to your task.
- When an input of the state is missing: no model turn. The runner makes the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact> and ends the run with the outcome `blocked`. The trace holds one `NEEDS-HUMAN` line that names the input. A person repairs the item and removes the label. Then go back to your task.
- When the issue holds two or more stage labels, or the tests-frozen line disagrees with the frozen commit (`ai-sdlc/common-knowledge/tracker/inputs-before-execution.md`): read `ai-sdlc/responsibilities/any-stage/stop-an-inconsistent-item.md`.
- When the item has a PR of its branch, and the PR is closed and not merged: no model turn. The runner adds the label <fact>tracker.labels:waiting-on-a-person</fact> and a person decides: the person reopens the PR, or moves the item to plan, and then removes the label. Only a PR of this repository that closed after the stage began counts. A close from before that time, or a PR of a fork, never parks the item. Then go back to your task.
- When the issue is in plan: read `ai-sdlc/routes/in-plan.md`.
- When the issue is in plan review: read `ai-sdlc/routes/in-plan-review.md`.
- When the issue is in red: read `ai-sdlc/routes/in-red.md`.
- When the issue is in red review: read `ai-sdlc/responsibilities/red-review/review-tests.md`.
- When the issue is in green: read `ai-sdlc/routes/in-green.md`.
- When the issue is in code review: read `ai-sdlc/routes/in-code-review.md`.
- When the issue is in merge: read `ai-sdlc/routes/in-merge.md`.
- When the issue has no state: go back to your task.
- Otherwise: go back to your task.

</switch>
