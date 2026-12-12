# System change

- An issue with the label <fact>tracker.labels:system-change</fact> changes a gate that the push hook runs. Its failing tests break that hook.
- The plan names the gate that breaks.
- The writer of the tests commits them with hooks. It pushes them once with <action>vcs:push-without-hook</action>. This is the only push without hooks that the process allows.
- The <fact>tracker.markers:tests-ready</fact> marker adds `no-verify=<gate>`.
- Every later push runs the hook. CI on the PR and the merge queue run every gate.
- After `VERDICT: APPROVED`, nobody queues the PR. The code reviewer adds the label <fact>tracker.labels:waiting-on-a-person</fact>. A person approves the merge.

<setup>

- `ai-sdlc/setup/vcs.md`

</setup>
