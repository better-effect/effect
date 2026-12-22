# Dispute a frozen test

<when>

- You believe that a frozen test is wrong.
- A frozen test contradicts a decision or a check that is already on main (a `DL-<n>` entry, a merged rule or gate). That is a dispute, not a plan gap: the frozen file must change.
- A merge of main made a frozen file stale, such as a fixture that main changed too, or an export that a frozen test imports and that main removed or renamed. A hand-resolved conflict in a frozen path needs a RED re-baseline.

</when>

<do>

- Add the effect `comment` on the issue with the marker <fact>tracker.markers:dispute</fact>, not on the PR: the RED author reads the newest marker of the issue. Name the test. Say why it contradicts the criterion or the spec. Give a 5W1H block for the change to the test.
- When main added a case id that a frozen case also uses (`[DP-25]` on both sides), name both cases in the dispute. Do not pick the new id: the RED re-baseline gives the RED case the next free id on main.
- Add the effect `push` for your work in progress. When the gates of the runner refuse the push for the test that the dispute names, the follow-up says so: add no effect `push`. Leave the commits in the worktree. The runner saves the commits that are not pushed as a patch in the run folder and names the patch in the trace. Name the head sha in the dispute marker. When the push passes, the work in progress is on the work branch: name the pushed head in the dispute marker. The frozen test can still fail there. Never skip a gate.
- When your run already pushed a change to a frozen path, commit the file at the frozen commit again before the dispute. When a hook refuses that commit, for example because the frozen file imports a name that main removed, push nothing more. Name the pushed commit and the frozen path in the dispute marker: the RED author restores or repairs the file.
- Move the issue back to red: add the effect `swap-state-label` from `green` to `red`, with the row `green-dispute`, after the comment of the dispute. The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`): the RED author has the next step.

</do>

<do-not>

- Do not edit the test.
- Do not commit or push a change to a frozen path, also not a regenerated fixture or a new digest that you measured. Put the new values, and the way you measured them, in the dispute marker. RED commits them.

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
