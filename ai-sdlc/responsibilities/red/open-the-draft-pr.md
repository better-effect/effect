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
- retry: read-back: the PRs of the work branch, the PR body before a line, and the dependencies of the issue.

</contract>

<do>

- When the change is to a process doc and another open PR changes one: open no PR. Add the effect `add-dependency` with the other issue as the blocker. The outcome is `blocked` with the release reason `blocked`. Skip the rest of this list, and go back to your task.
- When no PR exists: the effect `push` of the commit step comes first, then the effect `open-pr` with `draft` true. A result holds one effect `push` only: add none a second time. The body file holds the issue title, the closing line and the names of the failing tests.
- For an adopted PR: the effect `push` for the test commit on its branch is in the list already. Convert it to draft. Add the same body lines with the effect `edit-pr-body`.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
