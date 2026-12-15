# Check the mechanics of a PR

<when>

- You review code.

</when>

<do>

- Check that the PR closes its issue and that the titles match. The PR gets the issue title when it opens. A PR title with other words still matches when it names the same change. Report a title that names another change, or a change that is larger or smaller than the issue.
- The diff that you review goes from the commit that <action>vcs:merge-base</action> prints to the head. A merge of main into the branch brings changes of main, for example process docs or tools. They are not changes of the PR: do not review them and do not report them as unplanned files.
- Check the size. Check that the PR has one concern.
- Check that no frozen path changed after the tests were frozen.
- Check that nothing is in the spec mirror (`docs/architecture/**`, see `ai-sdlc/repository/knowledge/sync/files.md`).
- Check that each changed file is in the plan with a 5W1H block, or is one of the two mechanical changes that `green-scope.md` names: an EA-04 move-only split, or the stale output of a repo generator.
- Report any other unplanned file as a critical finding. When the change needs the file, the fix is a plan gap.

</do>

<then>

- Next: `ai-sdlc/tasks/check-the-special-parts-of-a-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/repository/knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
