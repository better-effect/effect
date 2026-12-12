# Write fence for a work branch

- A push is never forced. So a push lands only on top of the head that the agent built on.
- The <fact>tracker.markers:claim</fact> marker carries the last pushed commit of its holder.
- An agent that takes the item over starts from that commit.
- When a push is refused as not a fast-forward: stop and push nothing.
- When the branch holds a commit that you did not make: stop and push nothing.
