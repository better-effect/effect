# Dispute a frozen test

<when>

- You believe that a frozen test is wrong.
- A frozen test contradicts a decision or a check that is already on main (a `DL-<n>` entry, a merged rule or gate). That is a dispute, not a plan gap, also when the approved plan ordered the text or the path of the test: the frozen file must change.
- A merge of main made a frozen file stale, such as a fixture that main changed too, or an export that a frozen test imports and that main removed or renamed. A hand-resolved conflict in a frozen path needs a RED re-baseline.

</when>

<do>

- Add the effect `comment` on the issue with the marker <fact>tracker.markers:dispute</fact>, not on the PR: the RED author reads the newest marker of the issue. Name the test. Say why it contradicts the criterion or the spec. Give a 5W1H block for the change to the test.
- When main added a case id that a frozen case also uses (`[DP-25]` on both sides), name both cases in the dispute. Do not pick the new id: the RED re-baseline gives the RED case the next free id on main.
- Add the effect `push` for your work in progress only when it can pass the gates. Add no effect `push` when `inputs/main-conflicts.md` names a frozen path, when a commit of yours changed a frozen path, or when a gate refused the push for the disputed test: the runner then takes the dispute with no gate run and saves your commits as a patch in the run folder. Name the pushed head, or the head sha of the commits that are not pushed, in the dispute marker. Never skip a gate.
- When a commit of yours changed a frozen path and the test is right: set the file back to the text of the RED commit plus the changes of main. The gate `frozen-paths` compares the text, so it then passes. When you cannot make that text, name the commit and the path in the dispute marker: the RED author restores or repairs the file.
- Move the issue back to red: add the effect `swap-state-label` from `green` to `red`, with the row `green-dispute`, after the comment of the dispute. The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`): the RED author has the next step.

</do>

<do-not>

- Do not edit the test.
- Do not end with `blocked`, and ask no question: the dispute is the exit for a frozen path, also for a conflict with main in it.
- Do not commit or push a change to a frozen path, also not a regenerated fixture or a new digest that you measured. When the gate `main-merge` lists specs and files of main, copy the list into the dispute. Put the new values, and the way you measured them, in the dispute marker. RED commits them.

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
