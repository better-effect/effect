# Commit generator output

<when>

- Your change leaves the committed output of a generator stale.

</when>

<do>

- Run the generator.
- Commit its output in its own commit.
- Name the generator command in the PR body.

</do>

<do-not>

- Do not edit the output by hand.
- Do not mark new paths as generated. That needs a planned file entry.

</do-not>

<then>

- Next: continue with `ai-sdlc/responsibilities/green/implement-a-change.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/commands/generators.md`
- `ai-sdlc/common-knowledge/scope/green-scope.md`
- `ai-sdlc/common-knowledge/tracker/pr-body-lines.md`

</knowledge>
