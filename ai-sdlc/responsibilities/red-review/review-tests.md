# Review tests

<when>

- You hold the claim on an issue in red review.
- No open issue blocks it: `inputs/dependencies.json`.

</when>

<contract>

- inputs: the commit of the tests: the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker on the issue.
- judgment: model: each finding, and the criterion or the rule that it breaks.

</contract>

<do>

- When the newest stage marker is a <fact>tracker.markers:frozen-line-missing</fact> marker, do not review the tests again: read `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- When the newest stage marker is a test verdict that approves the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker, the review missed its label swap. Do not review the tests again: read `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- Work in the worktree of your work order. The runner made it on the work branch.
- Read `inputs/body-history.json`. When the body of the issue changed after the approving plan verdict, review against the approved text. A change of a criterion after the approval has no approval: report it as a critical finding that only a new plan review can fix, and `ai-sdlc/responsibilities/any-stage/request-changes.md` moves the item to plan review with the row `review-to-earlier-review`.
- Review the commit that the newest <fact>tracker.markers:tests-ready</fact> marker names. The `RED-SHA:` line of the PR body can name the commit of an earlier round: it is no reason to stop or to review that commit. Do not edit the line in this step: `ai-sdlc/responsibilities/red-review/freeze-the-tests.md` writes it after an approving verdict.
- Do these checks in order: the coverage, the failure, the form, the rules. After the rules, `ai-sdlc/routes/in-red-review-by-kind-of-work.md` names the next steps, such as the check of a changed API report, the verdict and the freeze. Do not list the folder to find them.
- A plan Base older than `origin/main` is no reason to stop the review. Red review does not run the plan-base check. RED actualized the plan when it started; later changes on main reach the branch with a merge of main. Report a plan gap only when a finding shows that a block of the plan no longer holds, as `ai-sdlc/responsibilities/red/actualize-the-plan.md` says.
- When a commit on main after the RED base changes a value that the tests pin (a rule count, a frozen pin file), the RED head fails after a merge of main. Report a critical finding that asks RED to merge main and measure the pins again. It is not a plan gap, because the plan blocks still hold.
- To check the RED head against the newest main, first run <action>vcs:list-merge-conflicts</action>: it changes no file. Then ask for a scratch worktree with the outcome `needs-input` and the request `scratch-worktree` with the base `issue-branch-merged-with-main`, and run the frozen specs on that tree. Do not commit the scratch merge: a commit without the hooks is forbidden also when it is never pushed. A conflict in a frozen path, or a frozen spec that fails after the merge, is a critical finding for RED.
- Write each finding with the file and line, the criterion or rule, and a 5W1H fix.

</do>

<do-not>

- Do not review tests that you may not review. The runner checks it again on a new read of the item before the verdict goes out.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red-review/check-the-coverage.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`
- `ai-sdlc/common-knowledge/review/findings.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/tracker/stage-record.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
