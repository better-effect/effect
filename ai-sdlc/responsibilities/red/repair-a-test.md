# Repair a test

<when>

- The plan is a test repair. The bug is inside a frozen path.

</when>

<contract>

- changes:
  - commit: the failing case, then the fix of the test, on the work branch.
  - pr-body-line: one line for each gate in the gate results.
- retry: read-back: the branch log before a second commit, and the PR body before a second line.
- judgment: model: whether the new case shows the bug of the plan.

</contract>

<do>

- First commit: add the failing case that shows the bug. Prove that it fails.
- Second commit: fix the test. Every case passes.
- When the plan says that the bug cannot be reproduced: make one commit.
- In the hand-off, name both commits.
- At the last commit every case passes, so the gates are the GREEN gates: run the local preflight of `ai-sdlc/common-knowledge/gates/gates.md` on that commit, and the checks of `ai-sdlc/responsibilities/red/prove-the-tests-fail.md`. Write one line for each gate in the gate results of the PR body: add the effect `edit-pr-body` with the whole new body in a file of the run folder. One test run of the project is not the gate results.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/scope/test-repair.md`

</knowledge>
