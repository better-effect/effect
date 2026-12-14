# Write the code verdict

<when>

- The findings are on the PR and the threads are tidy.

</when>

<do>

- Before the post, check that each check of the review ran on this head: the mechanics, the special parts, the test integrity, the standards, the migration, the clean room, the security, the performance and the bugs. When one did not run, post no verdict and set no status. Go back to the check of the mechanics and do the checks in order. A run went from the route of the kind of PR straight to the threads and posted `VERDICT: APPROVED` with status success, with most checks not done (#3120, PR #3154, 14 Dec).
- Post the verdict comment for this review, with the head commit.
- Put the findings that are not critical into one follow-up issue.

</do>

<do-not>

- Do not submit a formal "Approve" or "Request changes" review. The verdict comment and the `review/verdict` status are the whole verdict. When the tracker refused a formal review, nothing is missing: go on to the status (#3120, 14 Dec).

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/code-review/set-the-verdict-status.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`

</knowledge>
