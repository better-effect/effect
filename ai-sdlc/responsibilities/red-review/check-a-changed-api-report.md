# Check a changed API report

<when>

- The tests changed a public declaration.

</when>

<contract>

- outputs: finding: a hand edit of the report, a missing changeset, or a <fact>tracker.markers:finding-decision</fact> finding for a new public name that no answer of a person names.
- judgment: person: each new public name. It is never `model`, also when the review agrees with it.

</contract>

<do>

- Read the API report check of the head in `inputs/gate-logs/` and in `inputs/pr-checks.json`: the director ran the gates before the push. Check in `inputs/diff.patch` that each changed line of the report follows from a declaration change of the tests. A line that no declaration change explains is a hand edit.
- Check that a changeset exists.
- Report a hand edit in the report as a critical finding.
- Report each new public name that no answer of a person names, as a <fact>tracker.markers:finding-decision</fact> finding.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
