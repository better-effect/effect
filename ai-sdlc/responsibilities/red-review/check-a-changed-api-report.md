# Check a changed API report

<when>

- The tests changed a public declaration.

</when>

<contract>

- outputs: finding: a hand edit of the report, a missing changeset, or a <fact>tracker.markers:finding-decision</fact> finding for a new public name that neither the approved plan nor an answer names.
- judgment: model: whether a declaration change explains a line. A new public name is never the choice of this review: a decision issue settles it.

</contract>

<do>

- Read the API report check of the head in `inputs/pr-checks.json`. The gates of RED check no API report, so `inputs/gate-logs/` holds no log of it.
- Check in `inputs/diff.patch` that each changed line of the report follows from a declaration change of the tests. A line that no declaration change explains is a hand edit: report it as a critical finding.
- Check that a changeset exists.
- Report each new public name that neither the approved plan, nor the API sources of the specs (`ai-sdlc/repository/knowledge/sources.md` names the folder), nor an answer names, as a <fact>tracker.markers:finding-decision</fact> finding. Plan review settles the names of the plan: do not ask for them again.

</do>

<then>

- Next: `ai-sdlc/responsibilities/red-review/write-the-test-verdict.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/checks.md`

</knowledge>
