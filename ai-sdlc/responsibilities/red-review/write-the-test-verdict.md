# Write the test verdict

<when>

- The checks of the tests are done.

</when>

<contract>

- changes:
  - verdict: one test verdict on the PR.
  - issue: one follow-up issue for the findings that are not critical.
- outputs: verdict <fact>tracker.markers:verdict-approved</fact> or <fact>tracker.markers:verdict-changes-requested</fact>, with the round and the `sha=` of the newest <fact>tracker.markers:tests-ready</fact> marker.
- retry: read-back: the verdicts on the PR and the open follow-up issues, before a second post.
- judgment: model: whether a finding is critical. The round is a count.

</contract>

<do>

- Post one verdict comment on the PR for this review, with the commit of the tests. The commit of the tests is the `sha=` of the newest RED READY marker. A merge of main that came after that marker is not the commit of the tests. A run on #773 guessed this (14 Dec).
- When the tests ready marker repairs the findings of an earlier verdict, name each finding of that verdict in your verdict as fixed or not fixed, with the evidence. A finding that is not fixed stays a finding (#337, #1158).
- Put the findings that are not critical into one follow-up issue.

</do>

<do-not>

- Do not submit a formal review on the tracker.
- Do not set the commit status `review/verdict`. Only the code reviewer sets it.

</do-not>

<then>

- Approved: `ai-sdlc/responsibilities/red-review/freeze-the-tests.md`.
- Otherwise: `ai-sdlc/routes/after-a-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/review/critical-and-non-critical-findings.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/acceptance-criterion-rewording.md`

</knowledge>
