# Finish a test repair

<when>

- The plan is a test repair and lists no implementation files.

</when>

<do>

- Change no file.
- Run the preflight.

</do>

<then>

- The repair cannot be pushed only because of conflicts in implementation files, or the issue is a system change: `ai-sdlc/responsibilities/green/carry-a-test-repair.md`.
- Otherwise: `ai-sdlc/responsibilities/green/hand-off-an-implementation.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/test-repair.md`

</knowledge>
