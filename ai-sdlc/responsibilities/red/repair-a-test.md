# Repair a test

<when>

- The plan is a test repair. The bug is inside a frozen path.

</when>

<contract>

- changes:
  - commit: the failing case, then the fix of the test, on the work branch.
- retry: read-back: the branch log before a second commit.
- judgment: model: whether the new case shows the bug of the plan.

</contract>

<do>

- First commit: add the failing case that shows the bug. Prove that it fails.
- Second commit: fix the test. Every case passes.
- When the plan says that the bug cannot be reproduced: make one commit.
- In the hand-off, name both commits.
- At the last commit every case passes. No case fails at the head, so leave `expectedRedFailures` unset: the runner runs the gates with no expected failure.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/scope/test-repair.md`

</knowledge>
