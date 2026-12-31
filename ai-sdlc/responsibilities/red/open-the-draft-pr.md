# Open the draft PR

<when>

- The first test commit is pushed.

</when>

<contract>

- changes:
  - pull-request: a draft PR of the issue, or the adopted PR as a draft.
  - push: the test commit, to the branch of an adopted PR.
  - pr-body-line: the body lines, in an adopted PR.
  - dependency: on the issue of the other open process PR.
- retry: read-back: the PRs of the work branch, the remote head before a push, the PR body before a line, and the dependencies of the issue.

</contract>

<do>

- When the change is to a process doc and another open PR changes one: open no PR. Make your issue depend on the other one, and hand off.
- When no PR exists: open a draft PR with the issue title, the closing line, the names of the failing tests and the gate results.
- For an adopted PR: push the test commit to its branch. Convert it to draft. Add the same body lines.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
