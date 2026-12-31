# Open the PR without tests

<when>

- The plan lists no test files.
- No PR exists, or an adopted PR has no tests-frozen line.

</when>

<do>

- When the change is to a process doc and another open PR changes one: open no PR. Add the effect `add-dependency` with the other issue as the blocker. The outcome is `blocked` with the release reason `blocked`. Skip the rest of this list, and go back to your task.
- When no PR exists: add the effect `open-pr` with `draft` false, the issue title and the closing line in the body file. Write no tests-frozen line.
- For an adopted PR: add the effect `mark-pr-ready`.

</do>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
