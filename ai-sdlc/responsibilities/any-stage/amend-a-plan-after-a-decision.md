# Amend a plan after a decision

<when>

- A new decision changes a plan that is approved.

</when>

<do>

- Add the effect `comment` with the marker <fact>tracker.markers:plan-amendment</fact>: the decision, then the plan items that it removes.
- When the decision only removes items: keep the state. No new review round starts.
- When it adds or changes anything: send the amended plan back to plan review with the effect `swap-state-label`, with the row `decision-amends-plan`.

</do>

<then>

- Removal only: the same state.
- Anything else: plan review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
