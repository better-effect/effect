# Amend a plan for a plan gap

<when>

- The newest marker on the issue is "plan gap".
- Or the newest marker is "conflict" or "failed check": a sweep returned the broken PR from plan review. The files of the conflict, or the cause that the failed check names, are the gap.
- Or the newest marker is an `ANSWER` to a `QUESTION` of RED or GREEN on an approved plan. The answer is the gap.

</when>

<do>

- Read the files of the <fact>tracker.markers:plan-gap</fact> marker and why the change needs them.
- When the PR has failed checks, read the log of each failed job (<action>tracker:list-pr-checks</action>), and run each failed spec on the PR head. Each failure with a cause outside the plan is one more gap of this round.
- Recheck the plan's file anchors against the newest `origin/main`; update any that moved. Set the `Base:` line to the sha of `origin/main` that you measured on. When the plan has no `Base:` line, add it.
- Add each file to the plan, with its 5W1H block.
- Search the other files of the plan for the same cause as the gap, for example the same stale pin or count. Fix each one that you find in this round.
- Add a section that `ai-sdlc/common-knowledge/planning/plan-sections.md` now requires and the plan does not have.
- For a conflict, write in the steps how RED or GREEN resolves each conflicting file. Do not merge the main branch or change code in plan.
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
- `ai-sdlc/common-knowledge/planning/plan-sections.md`

</knowledge>
