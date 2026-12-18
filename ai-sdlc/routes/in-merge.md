# Route: in merge, by the condition of the PR

The runner takes this route from data. A session reads it only when its order names it.

- The approved commit is the `sha=` value of the newest `VERDICT: APPROVED` comment on the PR (`ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`). The verdict is a plain comment of the PR, as <action>tracker:read-pr</action> lists it in `comments`. It is not a formal review and not a review comment. A merge run looked in the reviews first and found none.

<switch>

- When the head is not the approved commit: read `ai-sdlc/responsibilities/merge/withdraw-a-merge-after-a-new-commit.md`.
- When the PR is not merge-ready any more: read `ai-sdlc/responsibilities/merge/withdraw-a-merge-that-is-not-ready.md`.
- When the queue ejected the PR: read `ai-sdlc/routes/in-merge-after-an-ejection.md`.
- When the PR is merged, or it is in the merge queue (`mergeQueueEntry` set) for the approved head: the queue does the rest. Check the head and the queue entry with <action>tracker:queue-state</action> (`headRefOid`, `mergeQueueEntry.state`); `gh pr view` has no `mergeQueueEntry` field. Check the issue with <action>tracker:read-issue-state</action>: open while the PR is queued, closed after the merge. Change nothing on the issue. This line has no responsibility file of its own: do not look for one. The next step waits on the merge, so the outcome is `handed-off` with the release reason `waiting`, not `stopped`: `ai-sdlc/common-knowledge/team-tools/work-order.md`.
- Otherwise: read `ai-sdlc/responsibilities/merge/queue-a-merge.md`.

</switch>
