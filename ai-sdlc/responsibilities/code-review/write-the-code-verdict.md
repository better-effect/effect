# Write the code verdict

<when>

- The findings are on the PR and the threads are tidy.

</when>

<do>

- Before the post, check that each check of the review ran on this head: the mechanics, the special parts, the test integrity, the standards, the steps of this repository, the security, the performance and the bugs. When one did not run, add no verdict and no status. Go back to the check of the mechanics and do the checks in order.
- Add the effect `comment` on the PR with the verdict marker for this review and the head commit.
- Put the findings that are not critical into one follow-up issue: add the effect `file-issue`.
- The verdict is approved, and a formal request for changes on an older commit stands: add the effect `dismiss-review` for each such review, after the verdict `comment` in the list. The runner refuses it before an approving verdict.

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
- `ai-sdlc/common-knowledge/review/an-old-request-changes-review.md`

</knowledge>
