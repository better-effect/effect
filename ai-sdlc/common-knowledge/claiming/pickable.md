# Pickable

- An issue is pickable for an agent when all of these hold.
- It is open and in a state that the agent works. The stage label is the state. An issue with no stage label is not pickable, also when an open PR closes it. A process PR (`docs(process)`) is not an item. When a marker or a verdict on the PR seems to say another state, the label still decides the pick and the route. A difference between the label and the stage record is a finding of the heal pass: `ai-sdlc/common-knowledge/tracker/stage-record.md`. Code review covers the states code-review and merge.
- It does not wait on a person.
- No agent holds a live claim for that state.
- The tracker shows no open issue that blocks it: <action>tracker:list-dependencies</action>. The author states (plan, red, green) ignore an open decision issue that blocks it. Review states never ignore it.
- For code review: the PR is ready and its checks have finished.
- Only these conditions count. A <fact>tracker.markers:released</fact> marker with the reason `blocked`, or a <fact>tracker.markers:settled</fact> marker that names another issue, does not make an issue unpickable. The blocker must be a dependency in the tracker. A "Depends on" line in the body that names an open issue with no tracker dependency is a gap: add the dependency with <action>tracker:add-dependency</action>, then take the next line of the pick list.

The order is the same for every agent:

- First by priority, from hotfix through P0, P1 and P2 to P3. No priority counts as P2.
- Inside one priority: first the issues with an open PR, then the issues without one.
- Then the issues that block more issues, then the oldest.
- Nothing else sorts: not the state, and not who worked on the issue before.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
