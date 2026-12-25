# In any state

- A changed spec contradicts the approved plan: the sync sends the issue back to plan.
- A decision changes the approved plan: when it only removes items, the state stays. Anything else goes back to plan review.
- An agent stops: the state stays. Its lease ends, and another agent takes the item over.
- An item fails in one state again and again: after <fact>limits:item-escalation</fact>, the runner adds the label <fact>tracker.labels:waiting-on-a-person</fact> and posts one <fact>tracker.markers:needs-a-person</fact> marker with the causes.
- A review stage of an item passes <fact>limits:review-rounds</fact>: the runner does the same.
- A person removes the label when the item may run again. The counts then start after that marker.
- Inside one run, <fact>limits:input-rounds</fact>, <fact>limits:gate-rounds</fact> and <fact>limits:paused-rounds</fact> bound the run.
