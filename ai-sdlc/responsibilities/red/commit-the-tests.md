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

- Edit only the RED scope: the test files, the stubs, the changeset and the RED changes of the plan. Send `change` with `base` and a `message` in the message form for tests.
- When the commit hook refuses the change, the follow-up names each finding. Edit the files and send `change` again with the new head as `base`. When the fix needs a file that the plan does not list, or the plan asks for what the hook refuses, report a plan gap with the output of the hook.
- Set `expectedRedFailures` to true in each result whose `change` holds a case that fails on purpose, also in a `needs-input` result: the gate `red-proof` judges each `change` by it. A `change` with no such case, for example the backbone, leaves it out.
- Change each RED file that the plan lists, or say in the ready marker why it needs no change.
- Add the effect `push` to the result. When you read the failures of the new cases in a report already, the `change`, the `push` and the hand-off go in one result.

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
