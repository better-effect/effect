# Take over an expired claim

<when>

- You picked an item.
- Another agent has a claim on it, and the lease of that claim is in the past. A claim that a matching <fact>tracker.markers:released</fact> marker ended needs no takeover: its ref goes as the claim refs file says for a released ref.

</when>

<do>

- Read the newest "claim" and <fact>tracker.markers:released</fact> markers again.
- When the claim is live now: stop.
- When the newest marker is a <fact>tracker.markers:released</fact> marker with the reason `lease-expired` for that claim, and this run did not post it, another agent is taking over: stop, take the next line of the pick list, and delete no ref. Two runs can take over the same claim within seconds.
- Read the newest marker of any kind and the stage label of the issue now, not from the pick run. A pick run takes minutes, and the old claim's run can hand off in that time. When a hand-off marker of that worker (for example `GREEN READY`) is newer than its last beat, or the stage label is not the state of the pick line, the item moved on: stop, post nothing, delete no ref, and start the list again (#609, 13 Dec). One exception: the hand-off marker is newer than the last beat, but the stage label is still the state of the pick line. The old run missed its label swap. Take over the claim as the next lines say, then do the missed swap as the route of the state says, for example `ai-sdlc/routes/in-plan.md` for a plan ready marker. A run on #1503 had to choose between this line and that route (14 Dec).
- When no newer <fact>tracker.markers:released</fact> marker exists: post the <fact>tracker.markers:released</fact> marker with the reason `lease-expired`. Its `worker=`, `lease-until=` and `run=` are those of the old claim, not yours.
- Read the markers once more just before you delete the old claim. When a claim marker is newer than the expired one, the claim ref is that agent's: stop.
- Delete the old claim. Create your own claim.
- Post your <fact>tracker.markers:claim</fact> marker. Assign the issue.
- A live process of the old run in its worktree does not stop the takeover: the lease decides. Do not touch that worktree and do not stop its process. Make your own worktree with the suffix `-2` (`ai-sdlc/common-knowledge/claiming/runs-and-slots.md`), and name the old worktree and its process in your trace note (#3135). The same holds when no process works there and the old worktree is clean, also when its branch holds commits of the old run that are not on the remote: those commits are not yours. Make your worktree on the remote branch as `ai-sdlc/common-knowledge/worktree.md` says, and name the old branch and its commits in your trace note (#1538).
- Two runs can take over the same claim within seconds, and both can post a claim marker. The newest claim marker holds the item. At your first beat, read the claim markers again. When the claim marker of another worker is newer than yours, stop: post no <fact>tracker.markers:released</fact> marker, delete no ref, and push nothing (#318, 13 Dec).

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
