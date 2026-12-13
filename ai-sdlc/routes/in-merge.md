# Route: in merge, by the condition of the PR

<switch>

- When the head is not the approved commit: read `ai-sdlc/responsibilities/merge/withdraw-a-merge-after-a-new-commit.md`.
- When the PR is not merge-ready any more: read `ai-sdlc/responsibilities/merge/withdraw-a-merge-that-is-not-ready.md`.
- When the queue ejected the PR: read `ai-sdlc/routes/in-merge-after-an-ejection.md`.
- When the PR is merged, or it is in the merge queue (`mergeQueueEntry` set) for the approved head: the queue does the rest. Check the head and the issue state, then read `ai-sdlc/responsibilities/work/release-a-claim.md` with the reason `stopped`.
- Otherwise: read `ai-sdlc/responsibilities/merge/queue-a-merge.md`.

</switch>
