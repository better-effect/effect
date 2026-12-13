# Review a plan

<when>

- You hold the claim on an issue in plan review.
- No open issue blocks it in the tracker: <action>tracker:list-dependencies</action>.

</when>

<do>

- Do these checks in order: the spec match, the criteria, the file list, the standards, the shape.
- When a plan relies on a measurable gate or prototype result, rerun the named check in a scratch worktree and compare its output with the plan.
- A plan can cite a throwaway GREEN with no pushed ref. Rebuild it from the file list of the plan and rerun the check. A count that the GREEN change does not move, for example lines that already exist, you may count on `origin/main`. Say in the verdict which of the two you did. When you can do neither, that is a finding: the plan names the commands of its measurement (#1158, 13 Dec).
- Stop when you reach the limit of findings.
- Write each finding with the section of the issue, the rule that it breaks, and a 5W1H fix.

</do>

<do-not>

- Do not review a plan from a model of your own vendor, except under the reviewer fallback.
- Do not trust a citation. Read what it cites.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-spec-match.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/review/findings.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`

</knowledge>
