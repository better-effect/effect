# Report an oversized PR

<when>

- The PR adds more lines than the hard limit of <fact>limits:pr-size</fact>.

</when>

<do>

- Report it as a mechanical finding.
- Leave out generated code and test spec files. Deleted lines are free.
- Count a formatter-only commit without whitespace. Do not count a rename-only commit.

</do>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/scope/one-issue-one-branch-one-pull-request.md`

</knowledge>
