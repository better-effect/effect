# Commit the tests

<when>

- The tests fail for the right reason.

</when>

<contract>

- changes:
  - commit: the RED scope (test files, stubs, generated files, changeset, planned RED changes), a new commit of the director in each round.
  - push: the work branch.
- on-failure: a refused push: the runner sends a follow-up. Add no effect `comment` with the <fact>tracker.markers:tests-ready</fact> marker while the push is refused.
- retry: read-back: the branch log before a second change.
- done-when: the result holds the effect `push` after your last change.

</contract>

<do>

- Make no commit and run no version control command. Edit only the RED scope: the test files, the stubs, the generated files, the changeset and the RED changes of the plan. Send `change` with `base` and a `message` in the message form for tests. The director stages every changed file of the worktree and commits it.
- When the commit hook of the director refuses the change: its follow-up names each finding. Edit the files that your scope allows, and send `change` again with the new head as `base`. When the fix needs a file that the plan does not list, or the plan asks for what the hook refuses, report a plan gap with the output of the hook, as `ai-sdlc/responsibilities/any-stage/report-a-plan-gap.md` says.
- In a later round, send a new `change`.
- Add the effect `push` to the result. When you read the failures of the new cases in a report already, the `change`, the `push` and the hand-off go in one result. The runner pushes after its gates; the gates replace the hook.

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
