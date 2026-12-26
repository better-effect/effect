# Queue a merge

<when>

- The issue is in the merge state.
- The PR is merge-ready and does not wait on a person, or a decision keeps its merge for a person (the first step below).

</when>

<do>

- When a decision keeps the merge of the PR for a person, do not queue it. There are two cases: the PR changes a process path (`ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`), or the list of PRs that a person merges in `ai-sdlc/repository/knowledge/review.md` holds it. Search for no other case. When that file holds no such list, read the decisions that the issue names. Add the effect `comment` with the marker <fact>tracker.markers:ready-for-owner-merge</fact> on the issue, and the effect `add-label` with the label <fact>tracker.labels:waiting-on-a-person</fact>. This is the row `merge-owner`. The outcome is `handed-off` with the release reason `waiting`. The person queues the PR. Skip the rest of this list.
- Add the PR to the merge queue for the approved head commit: add the effect `queue-pr`.
- Add the effect `comment` with the marker <fact>tracker.markers:queued</fact> on the issue, as each marker of the route. This is the row `merge-queue`.
- The outcome is `handed-off` with the release reason `waiting`: the queue does the merge, and `QUEUED` is no ready marker or verdict.

</do>

<do-not>

- Do not merge a PR outside the queue.

</do-not>

<then>

- The queue merges the PR: the issue closes, by the row `merge-done`.
- The queue ejects the PR: `ai-sdlc/responsibilities/merge/retry-the-queue.md` or `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/queue-a-pr.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/review/queue-state.md`
- `ai-sdlc/common-knowledge/gates/in-the-merge-queue.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`
- `ai-sdlc/repository/knowledge/review.md`

</knowledge>
