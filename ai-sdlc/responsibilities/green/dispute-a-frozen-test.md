# Dispute a frozen test

<when>

- You believe that a frozen test is wrong.
- A frozen test contradicts a decision or a check that is already on main (a `DL-<n>` entry, a merged rule or gate). That is a dispute, not a plan gap: the frozen file must change.

</when>

<do>

- Post the <fact>tracker.markers:dispute</fact> marker. Name the test. Say why it contradicts the criterion or the spec. Give a 5W1H block for the change to the test.
- Push your work in progress.
- Move the issue back to red. Release the claim.

</do>

<do-not>

- Do not edit the test.

</do-not>

<then>

- Next state: red.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/scope/green-never-edits-frozen-paths.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
