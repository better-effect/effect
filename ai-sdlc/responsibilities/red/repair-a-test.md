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

- First commit: add the failing case that shows the bug, in a `change` with `expectedRedFailures` true. Prove that it fails.
- Second commit: fix the test, in a `change` with `expectedRedFailures` false. Every case passes.
- When the plan says that the bug cannot be reproduced: make one commit.
- In the hand-off, name both commits.
- When no PR is open, add the effect `open-pr` as `ai-sdlc/responsibilities/red/open-the-draft-pr.md` says. Its body names the repaired cases in place of the failing tests.
- At the last commit every case passes, so the hand-off has `expectedRedFailures` false too.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/scope/test-repair.md`

</knowledge>
