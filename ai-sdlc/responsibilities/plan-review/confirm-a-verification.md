# Confirm a verification

<when>

- The newest marker of the author is "verified".

</when>

<do>

- Rerun the stated command at the stated commit.
- For a delivered issue: check each acceptance criterion at that commit.
- When you agree: post an approved verdict. Remove the stage label. Close the issue with <action>tracker:close-as-completed</action>. No workflow closes it for you (#2600, 13 Dec).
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
