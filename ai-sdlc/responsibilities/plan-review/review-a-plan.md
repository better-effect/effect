# Review a plan

<when>

- You hold the claim on an issue in plan review.
- No open issue blocks it: `inputs/dependencies.json`.

</when>

<do>

- The plan is the body of the issue, not a file in the repository: `ai-sdlc/common-knowledge/planning/plan-sections.md`.
- Read `inputs/plan-base-check.txt` of the run folder first. The runner ran the plan-base check on the saved body of the issue before your order. The file lists each file of the plan that changed on main since the `Base:` line, with the PR that changed it. When the file says that the check did not run, read each file of the plan on `origin/main` instead. Review the plan against the newest main.
- A change on main is a critical `[fix]` finding only when a step of the plan cannot be done as written on the newest main. These are the cases:
  - The text that a step edits is gone, or it changed so that the planned edit no longer fits.
  - A value that a step writes into a file changed, for example a count or a digest that RED puts into a frozen spec.
  - Main removed a file, a name or a target that the plan uses, or main already did a part of the plan.
  - Main added a file that must change with the plan, for example a new importer of a changed name.
  - The work order gives the merge state `dirty` for the PR, and the plan does not say how to resolve a conflicting file. To get the names of these files, ask for a `scratch-worktree` with the base `issue-branch-merged-with-main`: a merge that stops names them.
- Put all cases of the list above into one finding. Name each file and the PR that changed it. It counts as one finding against the limit, so go on with the other checks. These cases stay critical from round 3, with the tag `[fix:latest-change]`.
- Every other change on main is not critical, in each round. Samples: a line number that moved while the named text still stands once in the file, a file length, a count of cases that no step writes, and the number of commits behind main. Write them in one line of the verdict: `base refresh: <file>: <old> -> <new>`. This line gets no follow-up issue. RED merges main, gets the list of changed files in its order, and finds each place by its text.
- When the plan has no `Base:` line, that is a critical `[fix]` finding. Compare each file of the plan with `origin/main` and go on.
- In a re-review, read the earlier plan-review verdicts and the answers of the planner first. They are comments on the issue and on its PR: `inputs/issue-comments.json` and `inputs/pr-comments.json` hold all of them. `ai-sdlc/common-knowledge/review/round-number.md` says which comments are plan-review verdicts. Check that each earlier finding is fixed in the plan or answered.
- Do these checks in order. Each is a file in `ai-sdlc/responsibilities/plan-review/`: `check-the-spec-match.md`, `check-the-criteria.md`, `check-the-file-list.md`, `check-the-standards.md`, `check-the-shape.md`. They are not under `ai-sdlc/tasks/` or under an `activities/` folder.
- When a plan relies on a measurable gate or prototype result, read `inputs/measurements.md` and the reports that it names. For a rerun that they lack, ask the director with a `run-tests` or a `run-target` request (`ai-sdlc/common-knowledge/worktree.md`). `inputs/changed-lint.txt` holds the changed-lint check on the files of the plan, or the line `not run:` with the reason and the request that measures it. Compare an output with the plan. When it did not run and the plan has no count, ask for the check in your first `run-target` request. A listed file with a finding and no conversion block is a critical finding. A count that nobody measured is not. This step is a request to the director, not a command of yours. For each other rerun, ask only for the targets that the plan names, on the projects of the plan. The director runs no full check in a plan review: it can run for more than 15 minutes with no result. When the plan has a stale-base finding, skip the rerun: the planner measures again.
- A plan can cite a throwaway GREEN with no pushed ref. Read `inputs/plan-proof.md` and `inputs/plan-proof.patch`: they hold the last patch that the director ran for the planner, and the report of that run. Check that the patch matches the file list and the steps of the plan. A difference is a finding. Then use the report as the run of the check. Rebuild only what differs. To run the patch again, for example when a listed file changed on main, send a `run-tests` or a `run-target` request with `inputs/plan-proof.patch` in the field `patch`. The proof holds only a patch that ran with a `run-tests` request. The plan names its `run-target` runs in its measurements. When `inputs/plan-proof.md` says `none`, rebuild the edits from the file list of the plan as a patch, and send its text in the field `patch`: the director applies it in a scratch worktree and runs the check. A count that the GREEN change does not move, for example lines that already exist, you may count on `origin/main`. Say in the verdict which of these you did. When a rebuild of part of the planned files already makes the named check fail, that is enough for the finding: name the files that you rebuilt, do not rebuild the rest or ask for the test suites, and go on with the other checks. When you can do neither, that is a critical `[fix]` finding: the plan names the commands of its measurement. The same holds for a prototype or a probe whose helper is not on the plan base and not on `origin/main`, and whose command the plan does not give: do not stop the review. Write a critical `[fix]` finding that the plan must name the command and the files of the probe, go on with the other checks, and post the verdict.
- Stop at the limit <fact>limits:findings</fact>.
- Write each finding with the section of the issue, the rule that it breaks, and a 5W1H fix. When the fix holds code, a message or an order of events that no report proves, write `not run` next to it.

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
