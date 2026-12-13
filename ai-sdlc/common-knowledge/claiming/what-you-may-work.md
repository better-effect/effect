# What you may work

- You may work every state. These limits hold.
- Never review work whose author runs on your vendor. This holds for plan review, red review and code review. The setup file names the vendor of each model. The setup file also names each vendor whose models may review work by the same vendor; for that vendor this line does not hold.
- Never review your own work.
- You may author work on an item that you reviewed only when your review had no finding, and only in a new session. Never answer findings that you wrote.
- The agent that wrote the tests of an issue does not write its implementation. The <fact>tracker.markers:tests-ready</fact> marker names the author of the tests.
- Every model may take every state, also planning, plan review and code review.
- From round 3 of a review, take the item only when this worker id did not review it before. A different worker id may review even when it uses the same model.
- A decision issue: take it only when your vendor is not the vendor of the asker and not the vendor of an earlier pick. The body of the issue names the first. A label names the second.
- When no agent of another vendor can take a review, the reviewer fallback holds: `ai-sdlc/common-knowledge/review/reviewer-fallback.md`.

<setup>

- `ai-sdlc/setup/models.md`

</setup>
