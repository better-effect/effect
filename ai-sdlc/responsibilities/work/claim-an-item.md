# Claim an item

<when>

- You picked an item.

</when>

<do>

- Create the claim for the item and its state.
- Post the <fact>tracker.markers:claim</fact> marker. Assign the issue.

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

</knowledge>
