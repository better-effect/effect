# System change

- An issue with the label `system-change` (<fact>tracker.labels:other</fact>) carries its tests to the implementer from the first commit of the tests.
- The writer of the tests commits them in its worktree and runs them. It does not push.
- It posts the failing run and the commit on the issue. Then it hands off.
- The implementer takes those commits unchanged, adds the implementation, runs the full preflight and pushes both.
- A reviewer of the tests from another vendor checks that the frozen paths equal those commits. It freezes the tests before code review.
- No gate is skipped. A commit without hooks stays forbidden.
