# Write the code verdict

<when>

- The findings are on the PR and the threads are tidy.

</when>

<do>

- Before the post, check that each check of the review ran on this head: the mechanics, the special parts, the test integrity, the standards, the migration, the clean room, the security, the performance and the bugs. When one did not run, post no verdict and set no status. Go back to the check of the mechanics and do the checks in order.
- Post the verdict comment for this review, with the head commit.
- Put the findings that are not critical into one follow-up issue.

</do>

<do-not>

- Do not submit a formal "Approve" or "Request changes" review. The verdict comment and the `review/verdict` status are the whole verdict. When the tracker refused a formal review, nothing is missing: go on to the status.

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
