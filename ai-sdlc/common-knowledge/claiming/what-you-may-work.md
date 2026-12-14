# What you may work

- You may work every state. These limits hold.
- Never review work whose author runs on your vendor. This holds for plan review, red review and code review. The setup file names the vendor of each model. The setup file also names each vendor whose models may review work by the same vendor; for that vendor this line does not hold. A dispute is no review: the RED run that accepts or rejects it may run on the vendor or the model of the dispute author. A RED run on #328 had to guess this (14 Dec).
- Never review your own work. Your work is every round of the item that your worker id wrote, not only the newest one. Before a claim in plan review, red review or code review, read every hand-off marker of that state on all pages of the item (for example each PLAN READY marker), not only the newest. A later round by another worker id builds on your round, so you may not review it. A plan review of #2811 claimed round 3 after a check of only the newest PLAN READY marker, then found that its worker id wrote round 2 (13 Dec).
- You may author work on an item that you reviewed only when your review had no finding, and only in a new session. Never answer findings that you wrote. A verdict that requests changes has findings: its worker id never authors a later round of that item, in any state. A run on #358 had to guess this for a RED round after its round 3 review (14 Dec).
- The agent that wrote the tests of an issue does not write its implementation. The <fact>tracker.markers:tests-ready</fact> marker names the author of the tests.
- Every model may take every state, also planning, plan review and code review.
- From round 3 of a review, take the item only when this worker id did not review it before in the same review state. A verdict of this worker id in another state does not count: a plan review verdict does not stop a red review or a code review of the item. A different worker id may review even when it uses the same model. Rounds count in each review state.
- A decision issue: take it only when your vendor is not the vendor of the asker and not the vendor of an earlier pick. The body of the issue names the first. A label names the second.
- When no agent of another vendor can take a review, the reviewer fallback holds: `ai-sdlc/common-knowledge/review/reviewer-fallback.md`.

<setup>

- `ai-sdlc/setup/models.md`

</setup>
