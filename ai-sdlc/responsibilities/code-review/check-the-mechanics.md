# Check the mechanics of a PR

<when>

- You review code.

</when>

<do>

- Check that the PR closes its issue and that the titles match.
- Check the size. Check that the PR has one concern.
- Check that no frozen path changed after the tests were frozen.
- Check that nothing is in the spec mirror.
- Check that each changed file is in the plan with a 5W1H block, or is one of the two mechanical changes.
- Report any other unplanned file as a critical finding. When the change needs the file, the fix is a plan gap.

</do>

<then>

- Next: `ai-sdlc/responsibilities/code-review/check-the-test-integrity.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
