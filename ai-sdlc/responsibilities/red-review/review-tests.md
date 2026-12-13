# Review tests

<when>

- You hold the claim on an issue in red review.
- No open issue blocks it in the tracker: <action>tracker:list-dependencies</action>.

</when>

<do>

- Check out the branch in a worktree.
- Review the commit that the <fact>tracker.markers:tests-ready</fact> marker names.
- Do these checks in order: the coverage, the failure, the form, the rules.
- Write each finding with the file and line, the criterion or rule, and a 5W1H fix.

</do>

<do-not>

- Do not review tests from a model of your own vendor, except under the reviewer fallback.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/red-review/check-the-coverage.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews.md`
- `ai-sdlc/common-knowledge/review/reviewer-fallback.md`
- `ai-sdlc/common-knowledge/review/findings.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/pipeline/5w1h.md`

</knowledge>
