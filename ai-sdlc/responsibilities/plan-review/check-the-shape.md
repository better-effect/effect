# Check the shape of a plan

<when>

- You review a plan.

</when>

<do>

- Check that the plan has one concern.
- Check that the size is within the limit: <fact>limits:pr-size</fact>. Plan review has no size file of its own: the size file is a step of the planner (#1230).
- Check that the dependencies are named and not circular.
- Check that the migration rules for a plan hold.
- A step that labels the PR `risk-path`, or that waits for an owner merge, is stale. A decision of the owner (#1057) removed the label. It is a finding. One exception waits for a person's merge: the PR that adds the development-only running-ops registry of core (#466). Its plan states that wait in an acceptance criterion, and the merge step hands the PR to a person (`ai-sdlc/responsibilities/merge/queue-a-merge.md`). That is no finding.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/planning/migration-in-a-plan.md`

</knowledge>
