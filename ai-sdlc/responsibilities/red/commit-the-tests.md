# Commit the tests

<when>

- The tests fail for the right reason.

</when>

<contract>

- changes:
  - commit: the RED scope (test files, stubs, generated files, changeset, planned RED changes), a new commit in each round.
  - push: the work branch.
- on-failure: a refused push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
- retry: read-back: the branch log before a second commit.
- done-when: the result holds the effect `push` after your last commit.

</contract>

<do>

- Commit only the RED scope: the test files, the stubs, the generated files, the changeset and the RED changes of the plan, with the message form for tests.
- When the commit hook refuses the commit: fix each finding in a file that your scope allows, and commit again. When the fix needs a file that the plan does not list, or the plan asks for what the hook refuses, report a plan gap with the output of the hook, as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says.
- In a later round, add a new commit.
- Add the effect `push` to the result. The runner pushes after its gates; the gates replace the hook.

</do>

<do-not>

- Do not amend a commit.

</do-not>

<then>

- First round: `ai-sdlc/responsibilities/red/open-the-draft-pr.md`.
- Later rounds: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.
- The hook refuses the commit and the fix is a plan gap: `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/commit-messages.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`
- `ai-sdlc/common-knowledge/gates/before-every-push.md`
- `ai-sdlc/common-knowledge/pipeline/system-change.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
