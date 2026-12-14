# Claim an item

<when>

- You picked an item.

</when>

<do>

- Read the newest claim or released marker immediately before creating the ref, even when the pick line says the ref is free. Read it with <action>tracker:read-newest-claim-marker</action>, here and in the read before the post. Its output is one `CLAIM` or `RELEASED` line, or nothing. Any other output, for example the status of a PR, is a failed read: read again as that action says, and post no claim until a read gives a marker line or nothing (#770).
- Create the claim for the item and its state. Only a create that succeeds makes the ref yours. After HTTP 422 the ref is another worker's: you hold no ref, so delete none. Do not delete a ref that your create call did not make.
- Read the stage label after the create succeeded. When it is not the state of your claim, give the claim back as `ai-sdlc/common-knowledge/claiming/claiming-work.md` says: one issue holds claims of one state only.
- Read the newest marker again before posting your claim. A live claim with another run id is the claim of another worker, also when it has your agent id. If another worker has a live claim, delete only your ref, post no released marker, and start the pick list again.
- Post the <fact>tracker.markers:claim</fact> marker only after the create succeeded, and after the stage check and the marker read of the two steps above. The order is: create, read the stage label, read the newest marker, post. Run them as separate calls, and post only when each earlier call succeeded; never join them with `;` or `|| true` (#1156). Assign the issue. When a marker went out after a refused create, delete it and the assignment as `ai-sdlc/common-knowledge/claiming/claiming-work.md` says (#1158, 13 Dec).
- In the first claim marker, `step` is `claim-an-item`. Your first beat sets it to the step that you then work in (#1824, 13 Dec). When the route ends the work with no responsibility file, for example `in-merge`, the first beat sets the name of the route file, as the <fact>tracker.markers:claim</fact> marker says (#1715, 14 Dec). `head` is the head sha of the PR of the item: read it with <action>tracker:read-pr</action> before you post the marker, not from the pick line or an older marker. With no PR, `head` is `none`. `run` is your run id (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`). A run wrote the head of the previous round, and its beat had to correct it (#1823, 13 Dec).
- A line of new work in plan or red, below P0: before the claim, run the check before a held line of `ai-sdlc/common-knowledge/claiming/wip-limits.md`.
- A claim changes no label. The issue keeps its stage label until a step of the stage swaps it.

</do>

<do-not>

- Do not work without a claim.
- Do not hold both the tests and the implementation of one issue.
- Do not hold both a piece of work and its review.

</do-not>

<then>

- The claim is yours: go back to your task.
- The claim failed, and the lease of the other claim is in the past, or a newer <fact>tracker.markers:released</fact> marker ended it: `ai-sdlc/responsibilities/work/take-over-an-expired-claim.md`.
- The claim failed, and the other claim is live: go back to your task. Start its list again.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/claiming/runs-and-slots.md`

</knowledge>
