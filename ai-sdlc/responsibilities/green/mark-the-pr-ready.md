# Mark the PR ready

<when>

- The implementation is pushed. The PR is a draft.

</when>

<do>

- Mark the draft PR ready with <action>tracker:mark-pr-ready</action>.
- Put the new preflight results in the PR body with <action>tracker:edit-pr-body</action>.
- In the same edit, remove each section of the body that tells the RED state, for example "Failing tests" or "Expected red checks": at GREEN those tests pass. Keep the lines that `ai-sdlc/common-knowledge/tracker/pr-body-lines.md` names. A GREEN run on #3168 kept them and had to guess (14 Dec).

</do>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
