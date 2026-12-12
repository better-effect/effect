# Tell issues what changed

<when>

- A sync PR is open.

</when>

<do>

- Find each open issue that names a changed doc, heading or decision.
- Post the <fact>tracker.markers:spec-changed</fact> marker on it, with one sentence.
- When the change contradicts the plan of the issue: return the plan.
- When a changed doc describes work that no issue covers: file it.
- Release the sync claim.

</do>

<do-not>

- Do not touch an issue in the merge state.

</do-not>

<then>

- A contradiction: `ai-sdlc/responsibilities/any-stage/return-a-plan-that-a-spec-contradicts.md`.
- Uncovered work: `ai-sdlc/responsibilities/backlog/file-uncovered-spec-work.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`

</knowledge>
