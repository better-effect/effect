# Hand off a plan

<when>

- No template placeholder is left.
- Each acceptance criterion maps to at least one test file, unless the plan lists none.
- Each file has a 5W1H block.

</when>

<do>

- Run <action>vcs:fetch</action> just before the check: the check compares the Base sha with your local `origin/main`, and main can move during a long measurement. Read `inputs/plan-base-check.txt`: the runner ran <action>build:plan-base-check</action> on the saved body of the issue before your order. After you change the plan text, run it again on the saved body with the command of the work order, never with `--issue`, which calls `gh`. When the `Base:` sha is the sha of your `origin/main`, nothing changed since the measure: skip the check. When it cannot run in the scratch worktree of `inputs/measurements.md` (a missing package), run <action>vcs:changed-since</action> with the Base sha (the `Base:` line of the plan, `ai-sdlc/common-knowledge/planning/plan-sections.md`) and each file of the plan. When the plan has no `Base:` line, use the sha that its newest verdict or trial section names, and add the line. When neither names a sha, use the sha that main had when the newest <fact>tracker.markers:plan-ready</fact> marker of the issue was posted: <action>vcs:main-sha-at</action> with the time of that marker. For each path that it prints: read the file on origin/main and update its block. A printed path can be a file that the plan names only as a rule, such as a file under `ai-sdlc/`, and does not change. Read its change on main: when the rule now asks for other work, update the plan; otherwise no block changes. When a printed path feeds a number that the plan measured, for example a count of findings or of cases, measure it again on a merge of the new main. Then set Base to the new sha. When you set Base to a newer sha and measured nothing again, write in the body the sha that the measure ran on. Main can move again during the round: run the fetch and the check again just before each write of the body.
- The check reads only full paths. When the plan names files by a short name under a folder heading, also run <action>vcs:changed-since</action> with the Base sha and each such folder, and treat each printed file of the plan as above.
- When the plan concludes that the issue is not needed, and the body does not hold that conclusion yet: replace the plan with a short conclusion that gives the reason and the decision it rests on, and keep the text of the request. Add the effect `edit-issue-body` for it first.
- Add the effect `comment` with the marker <fact>tracker.markers:plan-ready</fact>.
- When RED needs files beyond the paths that `red-scope` allows by default (test files, `packages/*/src` files, top-level `tools/scripts/*.ts` files, changesets, generated files and one-line additions), start the comment with the marker, then put the `red-files` block in that same comment. The block is an HTML comment: the line `<!-- red-files`, then one path per line with no list dash, then the line `-->`. A later round repeats the whole block, also when the file list did not change: copy it from the PLAN READY marker of the round before, then change it as the plan changed. The `red-scope` check reads only the block of the PLAN READY that the approving verdict follows.
- The outcome is `handed-off` with the release reason `handoff` (`ai-sdlc/common-knowledge/team-tools/work-order.md`).
- Add the effect `swap-state-label` from `plan` to `plan-review`, with the row `plan-handoff`. It is the last effect of the list.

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
