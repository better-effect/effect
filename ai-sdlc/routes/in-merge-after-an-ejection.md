# Route: in merge, after an ejection

<switch>

- When the cause is outside the PR (the queue itself failed, a PR ahead of it failed, or a test failed that this PR does not touch, as `ai-sdlc/common-knowledge/review/queue-state.md` says; a merge conflict, such as the ejection reason `merge_conflict`, is a cause in the PR), and it is the first ejection of this head: read `ai-sdlc/responsibilities/merge/retry-the-queue.md`.
- Otherwise: read `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`.

</switch>
