# Test repair

Some bugs live inside a frozen path: a spec, a test helper or a fixture (for example under `tools/scripts/test/**` or `packages/*/test/**`). GREEN may not touch those, so RED fixes them alone:

1. The plan lists only RED files and says "test repair". Its GREEN list is empty.
2. RED commit 1 (`test(<pkg>): <what> red`) adds a failing case that shows the bug. CI is red on purpose.
3. RED commit 2 (`test(<pkg>): <what>`) fixes the bug. Every case passes.
4. If no test can reproduce the bug (for example runner speed), RED makes one commit, and the plan names the evidence (a CI log, a measurement). An issue that only adds cases for behaviour that already works takes this form too: each case has `[regression]` in its name, and the evidence is a run in which the case fails on a source that a `patch` breaks.
5. RED review reviews as usual: commit 1 fails for the right reason, commit 2 passes, and the fix is the one the plan describes. `RED-SHA` is the last RED commit.
6. GREEN changes no file: it asks for the push (the runner runs the gates), marks the PR ready and hands off to code review.
