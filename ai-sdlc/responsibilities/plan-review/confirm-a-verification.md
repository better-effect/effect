# Confirm a verification

<when>

- The newest marker of the author is "verified".

</when>

<do>

- Ask the director to run the stated command at the stated commit: a `run-tests` request with `at`, or a `run-target` request. Read its report.
- For a delivered issue: check each acceptance criterion at that commit.
- When you agree: add the effect `comment` with the approved verdict marker <fact>tracker.markers:verdict-approved</fact>. Then add the effect `close-issue` with the reason `completed` and the comment `Verified: {{url:<place>}}`, where the place is the place of the verdict `comment` in the list of effects. Add no effect `swap-state-label`: the close ends the item (row `verify-confirm`). No workflow closes it for you. The outcome is `completed` with the release reason `done`.
- When you disagree: request changes.

</do>

<then>

- Next: `ai-sdlc/routes/after-a-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/reviews-and-verdicts.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`

</knowledge>
