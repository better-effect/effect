# Convert a touched file

<when>

- You touch a file that is not converted to better-effect yet.

</when>

<do>

- Check whether conversion on touch has started.
- Before it starts: convert nothing that the plan lists as unconverted.
- After it starts: convert the whole file. Repeat until the full lint of the changed files passes.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/migration/convert-on-touch.md`
- `ai-sdlc/common-knowledge/migration/convert-on-touch-starts-after-980-and-877-merge.md`
- `ai-sdlc/common-knowledge/migration/scope.md`

</knowledge>
