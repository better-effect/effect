# Repair a test

<when>

- The plan is a test repair. The bug is inside a frozen path.

</when>

<do>

- First commit: add the failing case that shows the bug. Prove that it fails.
- Second commit: fix the test. Every case passes.
- When the plan says that the bug cannot be reproduced: make one commit.
- In the hand-off, name both commits.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/scope/test-repair.md`

</knowledge>
