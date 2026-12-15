# Hand off a plan

<when>

- No template placeholder is left.
- Each acceptance criterion maps to at least one test file, unless the plan lists none.
- Each file has a 5W1H block.

</when>

<do>

- Run <action>vcs:fetch</action> just before the check: the check compares the Base sha with your local `origin/main`, and main can move during a long measurement. Run <action>build:plan-base-check</action> on the issue. When the `Base:` sha is the sha of your `origin/main`, nothing changed since the measure: skip the check. When it cannot run in your worktree (a missing package), run <action>vcs:changed-since</action> with the Base sha (the `Base:` line of the plan, `ai-sdlc/common-knowledge/planning/plan-sections.md`) and each file of the plan. When the plan has no `Base:` line, use the sha that its newest verdict or trial section names, and add the line. For each path that it prints: read the file on origin/main and update its block. A printed path can be a file that the plan names only as a rule, such as a file under `ai-sdlc/`, and does not change. Read its change on main: when the rule now asks for other work, update the plan; otherwise no block changes. When a printed path feeds a number that the plan measured, for example a count of findings or of cases, measure it again on a merge of the new main. Then set Base to the new sha. When you set Base to a newer sha and measured nothing again, write in the body the sha that the measure ran on. The check reads the `Base:` line and the files of the plan from the issue body. Run it after you write the new body, not before: a run on the old body checks the old plan. Main can move again during the round: after each write of the body, run the fetch and the check again.
- The check reads only full paths. When the plan names files by a short name under a folder heading, also run <action>vcs:changed-since</action> with the Base sha and each such folder, and treat each printed file of the plan as above.
- When this round answers findings, the answer comment comes before the marker. Read the comments of the issue and find the answer comment of this round. When it is not there, post it first. It has no marker, and its first line is `Plan round <n>: answers to the plan review round <m> findings`: the answer step of the plan (answer-plan-findings.md) gives the two counts. Post the marker only after it.
- Post the <fact>tracker.markers:plan-ready</fact> marker.
- When RED needs files beyond the paths that `red-scope` allows by default (test files, `packages/*/src` files, top-level `tools/scripts/*.ts` files, changesets, generated files and one-line additions), start the comment with the marker, then put the `red-files` block in that same comment. The block is an HTML comment: the line `<!-- red-files`, then one path per line with no list dash, then the line `-->`. A later round repeats the whole block, also when the file list did not change: copy it from the PLAN READY marker of the round before, then change it as the plan changed. The `red-scope` check reads only the block of the PLAN READY that the approving verdict follows.
- Release the claim before the label swap, with the reason `handoff`: `ai-sdlc/responsibilities/work/release-a-claim.md`. A reviewer can claim a few seconds after the swap. A released marker after its claim reads as the end of its claim.
- Move the issue to plan review (<fact>tracker.labels:swap</fact>).

</do>

<then>

- Next state: plan review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`
- `ai-sdlc/repository/knowledge/scope.md`

</knowledge>
