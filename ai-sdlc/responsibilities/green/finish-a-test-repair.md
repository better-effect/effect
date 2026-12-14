# Finish a test repair

<when>

- The plan is a test repair and lists no implementation files.

</when>

<do>

- Change no file.
- Run the preflight.

</do>

<then>

- The repair cannot be pushed only because of conflicts in implementation files: `ai-sdlc/responsibilities/green/carry-a-test-repair.md`.
- The PR is a draft: `ai-sdlc/responsibilities/green/mark-the-pr-ready.md`. It marks the PR ready and puts the preflight results in the PR body, as step 6 of `ai-sdlc/common-knowledge/pipeline/test-repair.md` says. A GREEN run on #3200 found no route to it and had to guess (13 Dec).
- Otherwise: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`

</knowledge>
