# Check a changed API report

<when>

- The tests changed a public declaration.

</when>

<contract>

- outputs: finding: a hand edit of the report, a missing changeset, or a <fact>tracker.markers:finding-decision</fact> finding for a new public name that no answer of a person names.
- judgment: person: each new public name. It is never `model`, also when the review agrees with it.

</contract>

<do>

- Run the API report generator again. Check that the committed report equals its output.
- Check that a changeset exists.
- Report a hand edit in the report as a critical finding.
- Report each new public name that no answer of a person names, as a <fact>tracker.markers:finding-decision</fact> finding.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/commands/generators.md`

</knowledge>
