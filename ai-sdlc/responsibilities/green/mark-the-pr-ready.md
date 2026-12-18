# Mark the PR ready

<when>

- The implementation is pushed. The PR is a draft.

</when>

<do>

- Add the effect `mark-pr-ready` for the draft PR.
- Put the new preflight results in the PR body: add the effect `edit-pr-body` with the whole new body in a file of the run folder.
- In the same edit, remove each section of the body that tells the RED state, for example "Failing tests" or "Expected red checks": at GREEN those tests pass. Keep the lines that `ai-sdlc/common-knowledge/tracker/pr-body-lines.md` names.

</do>

<then>

- Next: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
