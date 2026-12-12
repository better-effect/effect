# Commit the tests

<when>

- The tests fail for the right reason. Your claim is still yours.

</when>

<do>

- Commit only the test files and the stubs, with the message form for tests.
- In a later round, add a new commit.
- Push. On an issue with the label <fact>tracker.labels:system-change</fact>, do not push: post the commit sha and the failing run on the issue.

</do>

<do-not>

- Do not amend a commit.

</do-not>

<then>

- First round: `ai-sdlc/responsibilities/red/open-the-draft-pr.md`.
- First round of a system-change issue: open no PR. `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.
- Later rounds: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/commit-messages.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`
- `ai-sdlc/common-knowledge/pipeline/system-change.md`

</knowledge>
