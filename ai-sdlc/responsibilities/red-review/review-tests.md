# Review tests

<when>

- You hold the claim on an issue in red review.
- No open issue blocks it in the tracker: <action>tracker:list-dependencies</action>.

</when>

<contract>

- inputs: the commit of the tests: the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker on the issue.
- judgment: model: each finding, and the criterion or the rule that it breaks.

</contract>

<do>

- When the newest stage marker is a <fact>tracker.markers:frozen-line-missing</fact> marker, do not review the tests again: read `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- When the newest stage marker is a test verdict that approves the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker, the review missed its label swap. Do not review the tests again: read `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- Check out the branch in a worktree.
- Review the commit that the newest <fact>tracker.markers:tests-ready</fact> marker names. The `RED-SHA:` line of the PR body can name the commit of an earlier round: it is no reason to stop or to review that commit. Do not edit the line in this step: `ai-sdlc/responsibilities/red-review/freeze-the-tests.md` writes it after an approving verdict. A red review of #3352 had to guess this (14 Dec).
- Do these checks in order: the coverage, the failure, the form, the rules. After the rules, `ai-sdlc/routes/in-red-review-by-kind-of-work.md` names the next steps, such as the check of a changed API report, the verdict and the freeze. Do not list the folder to find them.
- A plan Base older than `origin/main` is no reason to stop the review. Red review does not run the plan-base check. RED actualized the plan when it started; later changes on main reach the branch with a merge of main. Report a plan gap only when a finding shows that a block of the plan no longer holds, as `ai-sdlc/responsibilities/red/actualize-the-plan.md` says. Two red reviews of #882 stopped on a stale Base alone and sent the item back to plan (13 Dec).
- When a commit on main after the RED base changes a value that the tests pin (a rule count, a frozen pin file), the RED head fails after a merge of main. Report a critical finding that asks RED to merge main and measure the pins again. It is not a plan gap, because the plan blocks still hold. A red review of #1824 had to guess this for #3170 (13 Dec).
- To check the RED head against the newest main, first run <action>vcs:list-merge-conflicts</action>: it changes no file. Then merge main in a detached scratch worktree, `.worktrees/red-review-<n>-scratch` (<action>vcs:add-worktree-at-commit</action> on the RED head), with <action>vcs:merge-main-no-commit</action>, and run the frozen specs on the uncommitted tree. Do not commit the scratch merge: a commit without the hooks is forbidden also when it is never pushed. Remove the scratch worktree after the verdict. A conflict in a frozen path, or a frozen spec that fails after the merge, is a critical finding for RED. A red review of #358 took this method from a memory note and committed the scratch merge without the hooks (14 Dec).
- Write each finding with the file and line, the criterion or rule, and a 5W1H fix.

</do>

<do-not>

- Do not review tests that you may not review. Check it again on a new read of the item before you post the verdict.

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
