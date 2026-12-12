# System change

. An issue with the label `system-change` uses the same carry path from its first RED commit:

1. RED commits its specs locally and runs them. RED does not push.
2. RED posts the failing run and the commit SHA on the issue, then hands off to GREEN.
3. GREEN takes RED's commits unchanged, adds the implementation, runs the full preflight and pushes both.
4. A fresh RED reviewer from another vendor checks that the frozen paths equal RED's commits and writes `RED-SHA` (`ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`, `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`) before code review.

No gate is skipped. `--no-verify` stays forbidden ([DL-380](https://github.com/better-effect/effect/issues/2475)).
