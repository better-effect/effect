# Commit generator output

<when>

- Your change leaves the committed output of a generator stale.

</when>

<do>

- Ask the director to run the generator with a `run-target` request for the target that the plan names, and read its log. Put the files that it writes into the patch of your `change`.
- Commit its output in its own commit.
- Name the generator command in the PR body: add the effect `edit-pr-body` with the whole new body in a file of the run folder.

</do>

<do-not>

- Do not edit the output by hand.
- Do not mark new paths as generated. That needs a planned file entry.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`
- `ai-sdlc/repository/knowledge/scope.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
