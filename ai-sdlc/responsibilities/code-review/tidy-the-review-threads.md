# Tidy the review threads

<when>

- You are about to post a code verdict, and the findings of the checks are on the PR. The route of the kind of PR leads to the check of the mechanics, not to this step.

</when>

<do>

- Read the threads of the PR in `inputs/pr-threads.json`. Each effect names the PR (`pr`) and the node `id` of the thread (`thread`).
- Add the effect `resolve-thread` for each earlier thread whose fix is right.
- Add the effect `reopen-thread` for each thread whose fix is wrong.

</do>

<then>

- Next: `ai-sdlc/responsibilities/code-review/write-the-code-verdict.md`.

</then>
