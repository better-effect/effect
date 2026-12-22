# Tidy the review threads

<when>

- You are about to post a code verdict, and the findings of the checks are on the PR. The route of the kind of PR leads to the check of the mechanics, not to this step.

</when>

<do>

- Add the effect `resolve-thread` for each earlier thread whose fix is right.
- Add the effect `reopen-thread` for each thread whose fix is wrong.
- Add the effect `dismiss-review` for each formal request for changes that names an older commit.

</do>

<then>

- Next: `ai-sdlc/responsibilities/code-review/write-the-code-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/an-old-request-changes-review.md`

</knowledge>
