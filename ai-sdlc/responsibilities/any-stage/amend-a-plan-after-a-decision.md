# Amend a plan after a decision

<when>

- A new decision changes a plan that is approved.

</when>

<do>

- Post the <fact>tracker.markers:plan-amendment</fact> marker: the decision, then the plan items that it removes. This is the row `decision-amends-plan`.
- When the decision only removes items: keep the state. No new review round starts.
- When it adds or changes anything: send the amended plan back to plan review.

</do>

<then>

- Removal only: the same state.
- Anything else: plan review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
