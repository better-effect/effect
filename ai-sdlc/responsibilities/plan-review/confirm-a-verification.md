# Confirm a verification

<when>

- The newest marker of the author is "verified".

</when>

<do>

- Ask the director to run the stated command on main: a `run-tests` or a `run-target` request with the `base` `origin/main`. Use no `at`: it takes only a commit of the issue branch. When main moved since the stated commit, name both shas in the verdict. Read the report.
- For a criterion that asks for the full check, accept the evidence that `ai-sdlc/responsibilities/plan/verify-without-a-change.md` names. No request runs the full check.
- For a delivered issue: check each acceptance criterion at that commit.
- When you agree: add the effect `comment` with the approved verdict marker <fact>tracker.markers:verdict-approved</fact>. Then add the effect `close-issue` with the reason `completed` and the comment `Verified: {{url:<place>}}`, where the place is the place of the verdict `comment` in the list of effects. The first effect has the place 0. Add no effect `swap-state-label`: the close ends the item (row `verify-confirm`). No workflow closes it for you. The outcome is `completed` with the release reason `done`.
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
