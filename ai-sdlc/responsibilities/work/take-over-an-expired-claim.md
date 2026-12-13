# Take over an expired claim

<when>

- You picked an item.
- Another agent has a claim on it, and the lease of that claim is in the past, or a newer <fact>tracker.markers:released</fact> marker ended it.

</when>

<do>

- Read the newest "claim" and <fact>tracker.markers:released</fact> markers again.
- When the claim is live now: stop.
- When the newest marker is a <fact>tracker.markers:released</fact> marker with the reason `lease-expired` for that claim, and this run did not post it, another agent is taking over: stop, take the next line of the pick list, and delete no ref. Two runs can take over the same claim within seconds.
- When no newer <fact>tracker.markers:released</fact> marker exists: post the <fact>tracker.markers:released</fact> marker with the reason `lease-expired`. Its `worker=` and `lease-until=` are those of the old claim, not yours.
- Read the markers once more just before you delete the old claim. When a claim marker is newer than the expired one, the claim ref is that agent's: stop.
- Delete the old claim. Create your own claim.
- Post your <fact>tracker.markers:claim</fact> marker. Assign the issue.

</do>

<do-not>

- Do not wait after the end of the lease. There is no waiting time.
- Do not touch a live claim.

</do-not>

<then>

- The claim is yours: go back to your task.
- The claim is live, or another agent was faster: go back to your task. Start its list again.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`

</knowledge>
