# Check the shape of a plan

<when>

- You review a plan.

</when>

<do>

- Check that the plan has one concern.
- Check that the size is within the limit.
- Check that the dependencies are named and not circular.
- Check that the migration rules for a plan hold.
- A step that labels the PR `risk-path`, or that waits for an owner merge, is stale. A decision of the owner (#1057) removed the label. Only the exceptions that it names wait for a person's merge (`ai-sdlc/inbox/not-placed.md`). It is a finding.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/write-the-plan-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/planning/migration-in-a-plan.md`

</knowledge>
