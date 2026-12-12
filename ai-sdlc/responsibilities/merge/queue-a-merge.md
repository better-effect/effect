# Queue a merge

## When

- The issue is in the merge state.
- The PR is merge-ready and does not wait on a person.

## Do

- Add the PR to the merge queue for the approved head commit.
- Post the "queued" marker.
- Release the claim.

## Do not

- Do not merge a PR outside the queue.

## Then

- The queue merges the PR: the issue closes.
- The queue ejects the PR: `ai-sdlc/responsibilities/merge/retry-the-queue.md` or `ai-sdlc/responsibilities/merge/return-a-pr-that-failed-to-merge.md`.

## Knowledge

- `ai-sdlc/common-knowledge/commands/queue-a-pr.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/merge-ready.md`
- `ai-sdlc/common-knowledge/review/queue-state.md`
- `ai-sdlc/common-knowledge/gates/in-the-merge-queue.md`
