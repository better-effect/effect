# Review a plan

<when>

- You hold the claim on an issue in plan review.
- No open issue blocks it in the tracker: <action>tracker:list-dependencies</action>.

</when>

<do>

- Run <action>build:plan-base-check</action> on the issue first. Each listed file that changed on main since the `Base:` line is a critical `[fix]` finding: the planner measures again on the newest main and sets a new `Base:` line. A `How` line that says the branch is 0 commits behind main while main moved is part of the same finding. When main moved but no listed file changed, the plan is not stale: review it against the newest main, and a drift of main alone is no finding. When the plan has no `Base:` line, the action stops. The missing line is a critical `[fix]` finding. To check the files, take the sha of the newest measure that the plan names (for example "Measured on <sha>"), else the sha of main at the time of its plan-ready marker (<action>vcs:main-sha-at</action>), and run <action>vcs:changed-since</action> with it and each listed file.
- In a re-review, read the earlier plan-review verdicts and the answers of the planner first. They are comments on the issue and on its PR: <action>tracker:read-issue</action> and <action>tracker:read-pr</action> return all of them. `ai-sdlc/common-knowledge/review/round-number.md` says which comments are plan-review verdicts. Check that each earlier finding is fixed in the plan or answered.
- A review that only reads the code, the issue and the PR needs no worktree: read `origin/main` from the main checkout. A rerun of a check needs a scratch worktree (`ai-sdlc/common-knowledge/worktree.md`).
- Do these checks in order: the spec match, the criteria, the file list, the standards, the shape.
- When a plan relies on a measurable gate or prototype result, rerun the named check in a scratch worktree and compare its output with the plan. This step is an explicit request to run the tests, the builds and the checks that the plan names. A rule of your session against test runs does not stop it.
- A plan can cite a throwaway GREEN with no pushed ref. Rebuild it from the file list of the plan and rerun the check. A count that the GREEN change does not move, for example lines that already exist, you may count on `origin/main`. Say in the verdict which of the two you did. When you can do neither, that is a finding: the plan names the commands of its measurement.
- Check each commit and each order of commits that the plan names against the gates that the commits must pass, for example the gate of the frozen tests. A step that no gate lets pass is a critical `[fix]` finding: name the gate and the line of its source that refuses the step.
- Stop when you reach the limit of findings.
- Write each finding with the section of the issue, the rule that it breaks, and a 5W1H fix.

</do>

<do-not>

- Do not review a plan that you may not review. Check it again on a new read of the item before you post the verdict.
- Do not trust a citation. Read what it cites.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-spec-match.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/claiming/what-you-may-work.md`
- `ai-sdlc/common-knowledge/review/findings.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
