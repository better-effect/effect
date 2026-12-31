# Check the mechanics of a PR

<when>

- You review code.

</when>

<do>

- Check that the PR closes its issue and that the titles match. The PR gets the issue title when it opens. A PR title with other words still matches when it names the same change. Report a title that names another change, or a change that is larger or smaller than the issue.
- The diff that you review goes from the commit that <action>vcs:merge-base</action> prints to the head. A merge of main into the branch brings changes of main, for example process docs or tools. They are not changes of the PR: do not review them and do not report them as unplanned files.
- Check the size. Check that the PR has one concern.
- Check that no frozen path changed after the tests were frozen. In a worker run, read `inputs/frozen-diff.md`. The director wrote it from the local clone. It lists each frozen path that a commit of the branch changed after the frozen commit, and the patch of those paths. A change from a merge of main is not in the list. Do not ask the tracker for this diff. When the file says that no commit is frozen, this check has nothing to compare. When it says that a commit is not in the local clone or that a read failed, end as blocked and copy its reason into the cause.
- Check that nothing is in the spec mirror (`docs/architecture/**`, see `ai-sdlc/repository/knowledge/sources.md`).
- Check that each changed file is in the plan with a 5W1H block, or is one of the two mechanical changes that `ai-sdlc/repository/knowledge/scope.md` names: an EA-04 move-only split, or the stale output of a repo generator.
- Report any other unplanned file as a critical finding. When the change needs the file, the fix is a plan gap.

</do>

<then>

- Next: `ai-sdlc/tasks/check-the-special-parts-of-a-pr.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
