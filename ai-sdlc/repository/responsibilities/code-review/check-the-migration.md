# Check the migration in the code

<when>

- You review code that touches a file that was not converted.

</when>

<do>

- Convert on touch applies. Check that the full lint of the changed files passes.
- Check that each touched file is converted whole, or that its dogfood child merged first.
- A dogfood child: check the dogfood line. Check that each hand fix that a tool should have made has its own gap issue.
- A dogfood child that converts a source file: check that the file is in the changed-lint list, and that the gate output shows no findings.
- Check that no airlock call is outside the airlocks folder and the kernel.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/migration.md`
- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`

</knowledge>
