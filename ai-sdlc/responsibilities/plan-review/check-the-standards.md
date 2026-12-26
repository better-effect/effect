# Check the standards of a plan

<when>

- You review a plan.

</when>

<do>

- Look for standards rows that the plan missed for the surfaces that it touches.
- Report a missed mandatory row.
- Report a read of a caller object that the plan does not cover for a proxy, a getter that throws, or a value that changes between two reads (PC-053).
- Check that each new API, error and lint message passes the test "an agent can read it".
- For each new public name, option types and default constants included, check that the section "The form of a name" of `ai-sdlc/repository/knowledge/code.md` settles it, or that the plan names the answer or the decision that gives it. A name with none of these is a <fact>tracker.markers:finding-decision</fact> finding now: red review asks the same question after the tests are written.
- Report a plan that asks for BDD text in a spec, for example a header block of Given, When and Then lines. A spec has none (`ai-sdlc/repository/knowledge/code.md`), and the changed-lint check reports the comment.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-shape.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/sources.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`

</knowledge>
