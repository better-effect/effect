# Review tests

<when>

- You hold the claim on an issue in red review.
- No open issue blocks it: `inputs/dependencies.json`. A decision issue with `stage:approval` blocks nothing.

</when>

<contract>

- inputs: the commit of the tests: the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker on the issue.
- judgment: model: each finding, and the criterion or the rule that it breaks.

</contract>

<do>

- When the newest stage marker is a <fact>tracker.markers:frozen-line-missing</fact> marker, do not review the tests again: read `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- When the newest stage marker is a test verdict that approves the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker, the review missed its label swap. Do not review the tests again: read `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- Read `inputs/body-history.json`. When the body of the issue changed after the approving plan verdict, review against the approved text. A change of a criterion after the approval has no approval: report it as a critical finding that only a new plan review can fix, and `ai-sdlc/responsibilities/any-stage/request-changes.md` moves the item to plan review with the row `review-to-earlier-review`.
- Review the commit that the newest <fact>tracker.markers:tests-ready</fact> marker names. The `RED-SHA:` line of the PR body can name the commit of an earlier round: it is no reason to stop or to review that commit. Do not edit the line in this step: `ai-sdlc/responsibilities/red-review/freeze-the-tests.md` writes it after an approving verdict.
- Do these checks in order: the coverage, the failure, the form, the rules. After the rules, `ai-sdlc/routes/in-red-review-by-kind-of-work.md` names the next steps, such as the check of a changed API report, the verdict and the freeze.
- A plan Base older than `origin/main` is no reason to stop the review. Red review does not run the plan-base check. RED actualized the plan when it started; later changes on main reach the branch with a merge of main. Report a plan gap only when a finding shows that a block of the plan no longer holds, as `ai-sdlc/responsibilities/red/actualize-the-plan.md` says.
- When a commit on main after the RED base changes a value that the tests pin (a rule count, a frozen pin file), report a critical finding that asks RED to measure the pins again on the text of main. Do not ask RED for a merge: a worker may not merge, and the runner merges main before RED starts. It is not a plan gap, because the plan blocks still hold.
- To check the RED head against the newest main, send a `run-tests` request for the frozen specs with the `base` `issue-branch-merged-with-main`. The director makes the scratch merge and runs the specs there. A conflict in a frozen path, or a frozen spec that fails only after the merge, is a critical finding for RED. A conflict only in files that are not frozen is no finding: run the specs at the RED head, name the files for GREEN in the verdict, and go on.
- Read each failed check of the RED head in `inputs/pr-checks.json` and its log. A failure that no expected RED case causes, for example of the format or of a repository check, is a critical finding when its fix is in a frozen path: GREEN cannot repair it. `Verdict`, `review/verdict` and a `CI` that fails only with them stay red until code review approves: they are no finding.
- In the first round, report every gap that you find in every case. In a later round, judge the open findings and the changed cases first. A gap in a case that did not change is still a finding: write "missed in round <n>" in it.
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
