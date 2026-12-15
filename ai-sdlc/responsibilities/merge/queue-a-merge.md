# Queue a merge

<when>

- The issue is in the merge state.
- The PR is merge-ready and does not wait on a person, or a decision keeps its merge for a person (the first step below).

</when>

<do>

- When a decision keeps the merge of the PR for a person, do not queue it. The only such PR is the PR that adds the development-only running-ops registry of core (#466). Post the <fact>tracker.markers:ready-for-owner-merge</fact> marker on the issue, add the <fact>tracker.labels:waiting-on-a-person</fact> label, and release the claim with the reason `waiting`. The person queues the PR.
- Add the PR to the merge queue for the approved head commit.
- Post the <fact>tracker.markers:queued</fact> marker on the issue, as each marker of the route. A run had to guess between the issue and the PR (#678, 14 Dec).
- Release the claim with the reason `waiting`: the queue does the merge, and `QUEUED` is no ready marker or verdict. A run had to guess the reason (#839, 14 Dec).

</do>

<do-not>

- Do not merge a PR outside the queue.

</do-not>

<then>

- The queue merges the PR: the issue closes.
- The queue ejects the PR: `ai-sdlc/responsibilities/merge/retry-the-queue.md` or `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/queue-a-pr.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/review/queue-state.md`
- `ai-sdlc/common-knowledge/gates/in-the-merge-queue.md`

</knowledge>
