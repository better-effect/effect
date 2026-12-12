# Pickable

- An issue is pickable for an agent when all of these hold.
- It is open and in a state that the agent works. The stage label is the state. An issue with no stage label is not pickable, also when an open PR closes it. A process PR (`docs(process)`) is not an item. When a marker or a verdict on the PR seems to say another state, the label wins. Code review covers the states code-review and merge.
- It does not wait on a person.
- No agent holds a live claim for that state.
- Every issue on its "Depends on" line is closed. The author states (plan, red, green) ignore an open decision issue that a review added. Review states never ignore it.
- For code review: the PR is ready and its checks have finished.
- Only these conditions count. A <fact>tracker.markers:released</fact> marker with the reason `blocked`, or a <fact>tracker.markers:settled</fact> marker that names another issue, does not make an issue unpickable. The blocker must be on the "Depends on" line.

The order is the same for every agent:

- First the issues with an open PR. Then the issues without one.
- Inside each group: by priority, from hotfix through P0, P1 and P2 to P3. No priority counts as P2.
- Inside one priority: the "Depends on" order, then the oldest.
- Nothing else sorts: not the state, and not who worked on the issue before.
