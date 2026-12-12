# Check a rename repair

<when>

- The change only renames names.

</when>

<do>

- Check the proof in the PR body: the same spec titles and the same passing count.
- Check that the diff holds only the listed names, the API reports and the changeset.
- Check that each name has its rename trailer.
- Report any other change as a critical finding.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/pipeline/rename-repair.md`
- `ai-sdlc/common-knowledge/commands/commit-messages.md`

</knowledge>
