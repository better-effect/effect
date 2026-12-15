# Pickable

- An issue is pickable for an agent when all of these hold. Each condition reads one dimension of the item. Which value of each dimension blocks which state: `ai-sdlc/common-knowledge/states/dimensions-of-an-item.md`.
- It is open and in a state that the agent works. The stage label is the state. An issue with no stage label is not pickable, also when an open PR closes it. A process PR (`docs(process)`) is not an item. An issue with the label <fact>tracker.labels:kind-process-polish</fact> is never pickable, also with a stage label: skip its line of the pick list (#300). When a marker or a verdict on the PR seems to say another state, the label still decides the pick and the route. A difference between the label and the stage record is a finding of the heal pass: `ai-sdlc/common-knowledge/tracker/stage-record.md`. Code review covers the states code-review and merge.
- It does not wait on a person.
- No other run holds a live claim on the issue, in any state.
- The tracker shows no open issue that blocks it: <action>tracker:list-dependencies</action>. The author states (plan, red, green) ignore an open decision issue that blocks it. Review states never ignore it. One limit holds for the author states: when the newest `claim` or `released` marker is a `released` marker with the reason `blocked`, and the decision issue is still open, the issue is not pickable. Check this before the claim (#864).
- For code review: the PR is ready and its checks have finished.
- Each read of these checks succeeded: `ai-sdlc/common-knowledge/failures/failed-reads.md`.
- Only these conditions count. A <fact>tracker.markers:released</fact> marker with the reason `blocked`, or a <fact>tracker.markers:settled</fact> marker that names another issue, does not make an issue unpickable, except for the open decision issue that `ai-sdlc/common-knowledge/states/dimensions-of-an-item.md` names. The blocker must be a dependency in the tracker. A "Depends on" line in the body that names an open issue with no tracker dependency is a gap: add the dependency with <action>tracker:add-dependency</action>, then take the next line of the pick list.

The order of the pickable issues: `ai-sdlc/common-knowledge/claiming/pick-order.md`.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
