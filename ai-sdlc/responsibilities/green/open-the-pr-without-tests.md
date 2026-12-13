# Open the PR without tests

<when>

- The plan lists no test files.
- No PR exists, or an adopted PR has no frozen-tests line.

</when>

<do>

- When the change is to a process doc and another open PR changes one: open no PR. Make your issue depend on the other one, and hand off.
- When no PR exists: open it ready, with the issue title, the closing line and the gate results. Write no frozen-tests line.
- For an adopted PR: add the gate results to its body. Mark it ready.

</do>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/one-process-pr-at-a-time.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
