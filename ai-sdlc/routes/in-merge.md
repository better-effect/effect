# Route: in merge, by the condition of the PR

- The approved commit is the `sha=` value of the newest `VERDICT: APPROVED` comment on the PR (`ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`).

<switch>

- When the head is not the approved commit: read `ai-sdlc/responsibilities/merge/withdraw-a-merge-after-a-new-commit.md`.
- When the PR is not merge-ready any more: read `ai-sdlc/responsibilities/merge/withdraw-a-merge-that-is-not-ready.md`.
- When the queue ejected the PR: read `ai-sdlc/routes/in-merge-after-an-ejection.md`.
- When the PR is merged, or it is in the merge queue (`mergeQueueEntry` set) for the approved head: the queue does the rest. Check the head and the queue entry with <action>tracker:queue-state</action> (`headRefOid`, `mergeQueueEntry.state`); `gh pr view` has no `mergeQueueEntry` field. Check the issue with <action>tracker:read-issue-state</action>: open while the PR is queued, closed after the merge. Change nothing on the issue. The next step waits on the merge, so the release reason is `waiting`, not `stopped`: read `ai-sdlc/responsibilities/work/release-a-claim.md`.
- Otherwise: read `ai-sdlc/responsibilities/merge/queue-a-merge.md`.

</switch>
