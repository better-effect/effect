# System change

- An issue with the label <fact>tracker.labels:system-change</fact> changes a gate that the runner runs before a push and that CI runs.
- The plan names that gate, and the backbone form that keeps it running.
- RED commits a backbone first. The whole repository compiles and builds with it, and only the behaviour is missing. So the backbone and the tests go through the normal commit hook, and no gate is skipped.
- The commit hook and the gates can run the code that the issue changes. A stub in that code stops them. Such a function keeps its old body in the backbone, and only its types change: `ai-sdlc/repository/knowledge/stubs.md`. When no such form compiles, it is a plan gap. Do not switch the hook off.
- A worker never pushes. RED adds the effect `push`, and the runner pushes after its gates.
- Every later push goes through the gates of the runner again. CI on the PR and the merge queue run every gate.
- After `VERDICT: APPROVED`, nobody queues the PR. The code reviewer adds the label <fact>tracker.labels:waiting-on-a-person</fact>. A person approves the merge.
