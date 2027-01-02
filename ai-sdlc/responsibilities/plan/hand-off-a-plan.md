# Hand off a plan

<when>

- No template placeholder is left.
- Each acceptance criterion maps to at least one test file, unless the plan lists none.
- Each file has a 5W1H block.
- Or the plan concludes that the issue is not needed.

</when>

<do>

- Read `inputs/plan-base-check.txt`: the runner ran <action>build:plan-base-check</action> on the saved body of the issue before your order. The runner runs the plan-base gate again on the body file of your hand-off, and sends a failure back as a follow-up. Run no fetch and no check yourself: your order is read only and writes no ref. For each path that the file prints: search the file on `origin/main` for the text that the plan names. When the text stands there once and the planned edit still fits, the block stays as it is, also when its line number moved. Otherwise update the block. A printed path can be a file that the plan names only as a rule, such as a file under `ai-sdlc/`, and does not change. Read its change on main: when the rule now asks for other work, update the plan; otherwise no block changes. When a printed path feeds a number that the plan measured, for example a count of findings or of cases, ask the director for the value with a `run-tests` request and `base` `origin/main`, then read the report. Then set Base to the sha that the file names. When the plan has no `Base:` line (`ai-sdlc/common-knowledge/planning/plan-sections.md`), add it with that sha. When you set Base to a newer sha and measured nothing again, write in the body the sha that the measure ran on.
- Write each path of the plan in full, from the root of the repository. The check does not see a short name under a folder heading.
- Write no step that merges main into the branch. The runner merges main before RED and GREEN start. When a merge has a conflict, name only the conflicting files and which side holds.
- When the plan concludes that the issue is not needed, and the body does not hold that conclusion yet: replace the plan with a short conclusion and keep the text of the request. Start the first line of the conclusion with the words `Not needed`: the runner reads them. Give the reason and its proof: a decision, a merged PR, or the file and the text on `origin/main` that already meets the request. Add the effect `edit-issue-body` for it first. Such a plan needs no 5W1H block and no other section except `Base:`.
- Add the effect `comment` with the marker <fact>tracker.markers:plan-ready</fact>.
- When RED needs files beyond the paths that `red-scope` allows by default (test files, `packages/*/src` files, top-level `tools/scripts/*.ts` files, changesets, generated files and one-line additions), start the comment with the marker, then put the `red-files` block in that same comment. The block is an HTML comment: the line `<!-- red-files`, then one path per line with no list dash, then the line `-->`. A later round repeats the whole block, also when the file list did not change: copy it from the PLAN READY marker of the round before, then change it as the plan changed. The `red-scope` check reads only the block of the PLAN READY that the approving verdict follows.
- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
- Add the effect `swap-state-label` from `plan` to `plan-review`, with the row `plan-handoff`. It is the last effect of the list.

- Repeat the line `Planned added lines: 120` from the plan in the handoff comment, using the same number. Keep the batch membership lines at the start of the issue when editing a batch plan.

</do>

<then>

- Next state: plan review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/team-tools/work-order.md`
- `ai-sdlc/repository/knowledge/scope.md`

</knowledge>
