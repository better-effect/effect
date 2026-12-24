# Review a plan

<when>

- You hold the claim on an issue in plan review.
- No open issue blocks it: `inputs/dependencies.json`.

</when>

<do>

- The plan is the body of the issue, not a file in the repository: `ai-sdlc/common-knowledge/planning/plan-sections.md`.
- Read `inputs/plan-base-check.txt` of the run folder first. The runner ran <action>build:plan-base-check</action> on the saved body of the issue, in a scratch worktree at `origin/main`, before your order. Run it yourself only when the file says that it did not run: use the command of the work order, never `--issue`, which calls `gh`. A listed file that changed on main since the `Base:` line is a critical `[fix]` finding only in two cases: <action>vcs:list-merge-conflicts</action> names the file (the issue has a PR branch), or a line anchor or a number that the plan measured in that file no longer holds on the newest main. Then the planner measures again on the newest main and sets a new `Base:` line. Each other changed file is no critical finding: write it in one non-critical line `base refresh: <files>`. RED merges main into the branch before its sha, so the change reaches the branch there. The files of the two cases are one critical `[fix]` finding: name each file and the PR that changed it in that finding. It counts as one finding against the limit, so go on with the other checks. A `How` line that says the branch is 0 commits behind main while main moved is part of the same finding. This check runs in each round, also from round 3: a critical base finding is a problem of the latest change, as `ai-sdlc/common-knowledge/review/reviews.md` says, not a new gap for a follow-up issue. When main moved but no listed file changed, the plan is not stale: review it against the newest main, and a drift of main alone is no finding. When the plan has no `Base:` line, the action stops. The missing line is a critical `[fix]` finding. To check the files, take the sha of the newest measure that the plan names (for example "Measured on <sha>"), else the sha of main at the time of its plan-ready marker (<action>vcs:main-sha-at</action>), and run <action>vcs:changed-since</action> with it and each listed file.
- In a re-review, read the earlier plan-review verdicts and the answers of the planner first. They are comments on the issue and on its PR: `inputs/issue-comments.json` and `inputs/pr-comments.json` hold all of them. `ai-sdlc/common-knowledge/review/round-number.md` says which comments are plan-review verdicts. Check that each earlier finding is fixed in the plan or answered.
- Do these checks in order. Each is a file in `ai-sdlc/responsibilities/plan-review/`: `check-the-spec-match.md`, `check-the-criteria.md`, `check-the-file-list.md`, `check-the-standards.md`, `check-the-shape.md`. They are not under `ai-sdlc/tasks/` or under an `activities/` folder.
- When a plan relies on a measurable gate or prototype result, read `inputs/measurements.md` and the reports that it names. For a rerun that they lack, ask the director with a `run-tests` or a `run-target` request (`ai-sdlc/common-knowledge/worktree.md`). `inputs/changed-lint.txt` holds the changed-lint check on the files of the plan, or the line `not run:` with the reason and the request that measures it. Compare an output with the plan. When it did not run and the plan has no count, ask for the check in your first `run-target` request. A listed file with a finding and no conversion block is a critical finding. A count that nobody measured is not. This step is a request to the director, not a command of yours. For each other rerun, ask only for the targets that the plan names, on the projects of the plan. The director runs no full check in a plan review: it can run for more than 15 minutes with no result. When the plan has a stale-base finding, skip the rerun: the planner measures again.
- A plan can cite a throwaway GREEN with no pushed ref. Read `inputs/plan-proof.md` and `inputs/plan-proof.patch`: they hold the last patch that the director ran for the planner, and the report of that run. Check that the patch matches the file list and the steps of the plan. A difference is a finding. Then use the report as the run of the check. Rebuild only what differs. To run the patch again, for example when a listed file changed on main, send a `run-tests` or a `run-target` request with `inputs/plan-proof.patch` in the field `patch`. The proof holds only a patch that ran with a `run-tests` request. The plan names its `run-target` runs in its measurements. When `inputs/plan-proof.md` says `none`, rebuild the edits from the file list of the plan as a patch, and send its text in the field `patch`: the director applies it in a scratch worktree and runs the check. A count that the GREEN change does not move, for example lines that already exist, you may count on `origin/main`. Say in the verdict which of these you did. When a rebuild of part of the planned files already makes the named check fail, that is enough for the finding: name the files that you rebuilt, do not rebuild the rest or ask for the test suites, and go on with the other checks. When you can do neither, that is a critical `[fix]` finding: the plan names the commands of its measurement. The same holds for a prototype or a probe whose helper is not on the plan base and not on `origin/main`, and whose command the plan does not give: do not stop the review. Write a critical `[fix]` finding that the plan must name the command and the files of the probe, go on with the other checks, and post the verdict.
- Stop when you reach the limit of findings.
- Write each finding with the section of the issue, the rule that it breaks, and a 5W1H fix.

</do>

<do-not>

- Do not review a plan that you may not review. The runner checks it again on a new read of the item before the verdict goes out.
- Do not trust a citation. Read what it cites.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-spec-match.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/worktree.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`
- `ai-sdlc/common-knowledge/review/findings.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`
- `ai-sdlc/common-knowledge/commands/forbidden-vcs-actions.md`

</knowledge>
