# Report an oversized PR

<when>

- The PR adds more lines than the hard limit.

</when>

<do>

- Report it as a mechanical finding.
- Leave out generated code and test spec files. Deleted lines are free.
- Count a formatter-only commit without whitespace. Do not count a rename-only commit.

</do>

<then>

- Next: continue with `ai-sdlc/responsibilities/code-review/check-the-mechanics.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/scope/one-issue-one-branch-one-pull-request.md`

</knowledge>
