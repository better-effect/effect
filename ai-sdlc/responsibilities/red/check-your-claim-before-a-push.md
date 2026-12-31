# Check your claim before a push

<when>

- You are about to push the tests.

</when>

<contract>

- changes: merge: the remote branch into yours, when its new commits only merge main.
- outputs: result: the claim is yours and the push is free, or a stop.
- retry: read-back: the branch log before a second merge.

</contract>

<do>

- Read the issue again.
- When the newest <fact>tracker.markers:claim</fact> marker is not yours: stop. Push nothing.
- When the push is refused, or the branch has a commit that you did not make: stop. Push nothing. A commit that only merges main is not a stop: do as `ai-sdlc/common-knowledge/claiming/write-fence-for-issue-n.md` says.

</do>

<then>

- The claim is yours and the push is free: `ai-sdlc/responsibilities/red/commit-the-tests.md`.
- After a stop: go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/write-fence-for-issue-n.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
