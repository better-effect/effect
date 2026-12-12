# Repair a test

## When

- The plan is a test repair. The bug is inside a frozen path.

## Do

- First commit: add the failing case that shows the bug. Prove that it fails.
- Second commit: fix the test. Every case passes.
- When the plan says that the bug cannot be reproduced: make one commit.
- In the hand-off, name both commits.

## Then

- Next: `ai-sdlc/responsibilities/red/hand-off-failing-tests.md`.

## Knowledge

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`
- `ai-sdlc/common-knowledge/scope/test-repair.md`
