# What you may work

- You may work every state. These limits hold.
- Never review work whose author runs on your vendor. This holds for plan review, red review and code review. The setup file names the vendor of each model.
- Never review your own work.
- The agent that wrote the tests of an issue does not write its implementation. The <fact>tracker.markers:tests-ready</fact> marker names the author of the tests.
- Planning and plan review need a model of the top tier. A model outside the top tier never takes them, also when no other item is pickable. Code review needs the top tier or a model that the setup file recommends for review.
- From round 3 of a review, take the item only when you did not review it before.
- A decision issue: take it only when your vendor is not the vendor of the asker and not the vendor of an earlier pick. The body of the issue names the first. A label names the second.
- When no agent of another vendor can take a review, the reviewer fallback holds: `ai-sdlc/common-knowledge/review/reviewer-fallback.md`.

<setup>

- `ai-sdlc/setup/models.md`

</setup>
