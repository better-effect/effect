# System change

- An issue with the label <fact>tracker.labels:system-change</fact> changes a gate that the runner runs before a push and that CI runs. Its failing tests can fail that gate.
- The plan names the gate that breaks.
- The writer of the tests commits them with hooks and adds the effect `push`. A worker never pushes. The runner pushes after its gates, with the local hook switched off: <action>vcs:push-without-hook</action> is that push.
- The <fact>tracker.markers:tests-ready</fact> marker adds `no-verify=<gate>`.
- Every later push goes through the gates of the runner again. CI on the PR and the merge queue run every gate.
- After `VERDICT: APPROVED`, nobody queues the PR. The code reviewer adds the label <fact>tracker.labels:waiting-on-a-person</fact>. A person approves the merge.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
