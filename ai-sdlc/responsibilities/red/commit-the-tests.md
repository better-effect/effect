# Commit the tests

<when>

- The tests fail for the right reason. Your claim is still yours.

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
- In a later round, add a new commit.
- Add the effect `push` to the result. On an issue with the label <fact>tracker.labels:system-change</fact>, the runner pushes with <action>vcs:push-without-hook</action>.

</do>

<do-not>

- Do not amend a commit.

</do-not>

<then>

- First round: `ai-sdlc/responsibilities/red/open-the-draft-pr.md`.
- Later rounds: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/commit-messages.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`
- `ai-sdlc/common-knowledge/pipeline/system-change.md`
- `ai-sdlc/common-knowledge/worktree.md`

</knowledge>
