# Amend a plan for a plan gap

<when>

- The newest marker on the issue is "plan gap".

</when>

<do>

- Read the files of the <fact>tracker.markers:plan-gap</fact> marker and why the change needs them.
- Recheck the plan's file anchors against the newest `origin/main`; update any that moved.
- Add each file to the plan, with its 5W1H block.
- Change a criterion or a test file only when the gap needs it.

</do>

<do-not>

- Do not write the plan again from the start.
- Do not close the PR or delete its branch. The work finishes on the same PR.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan/hand-off-a-plan.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/planning/files-a-plan-must-list.md`

</knowledge>
