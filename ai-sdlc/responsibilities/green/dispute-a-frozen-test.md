# Dispute a frozen test

<when>

- You believe that a frozen test is wrong.
- A frozen test contradicts a decision or a check that is already on main (a `DL-<n>` entry, a merged rule or gate). That is a dispute, not a plan gap: the frozen file must change.
- A merge of main made a frozen file stale, such as a fixture that main changed too, or an export that a frozen test imports and that main removed or renamed (#337, 14 Dec). A hand-resolved conflict in a frozen path needs a RED re-baseline.

</when>

<do>

- Post the <fact>tracker.markers:dispute</fact> marker on the issue, not on the PR: the RED author reads the newest marker of the issue. Name the test. Say why it contradicts the criterion or the spec. Give a 5W1H block for the change to the test.
- When main added a case id that a frozen case also uses (`[DP-25]` on both sides), name both cases in the dispute. Do not pick the new id: the RED re-baseline gives the RED case the next free id on main.
- Push your work in progress. When the pre-push hook refuses the push for the test that the dispute names, push nothing. Keep the commit on a local branch, and name the branch and the commit in the dispute marker. When the hook passes, the work in progress is on the work branch: name the pushed head in the dispute marker. The frozen test can still fail there. Never skip the hook.
- When your run already pushed a change to a frozen path, commit the file at the frozen commit again before the dispute. When a hook refuses that commit, for example because the frozen file imports a name that main removed, push nothing more. Name the pushed commit and the frozen path in the dispute marker: the RED author restores or repairs the file. A GREEN run on #337 pushed a frozen spec and could not commit its restore (14 Dec).
- Move the issue back to red (<fact>tracker.labels:swap</fact>), then release the claim with the reason `handoff` (`ai-sdlc/responsibilities/work/release-a-claim.md`): the RED author has the next step. Do it in this order: post the dispute, swap the label, release. A GREEN run on #328 found no order (14 Dec).

</do>

<do-not>

- Do not edit the test.
- Do not commit or push a change to a frozen path, also not a regenerated fixture or a new digest that you measured. Put the new values, and the way you measured them, in the dispute marker. RED commits them. A GREEN run on #677 pushed a regenerated `changed-lint-baseline.json` with its dispute, and the next RED run stopped (13 Dec).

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
