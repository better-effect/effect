# Freeze the tests

<when>

- You approved the tests.

</when>

<do>

- Write the "tests frozen" line with the commit in the PR body. Replace an older line.
- Move the issue to green: swap `stage:red-review` to `stage:green` with <action>tracker:swap-state-label</action>, and read the labels back.
- Release the claim.

</do>

<do-not>

- Do not write this line in any other responsibility. Only the test review writes it.

</do-not>

<then>

- Next state: green. The frozen paths are locked to that commit.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`

</knowledge>
