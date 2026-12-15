# Check the standards of a plan

<when>

- You review a plan.

</when>

<do>

- Look for standards rows that the plan missed for the surfaces that it touches.
- Report a missed mandatory row.
- Report a read of a caller object that the plan does not cover for a proxy, a getter that throws, or a value that changes between two reads (PC-053).
- Check that each new API, error and lint message passes the test "an agent can read it".
- Report a plan that asks for BDD text in a spec, for example a header block of Given, When and Then lines. A spec has none (`ai-sdlc/repository/knowledge/code/tests-have-no-bdd-text.md`), and the changed-lint check reports the comment.

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-shape.md`.

</then>

<knowledge>

- `ai-sdlc/repository/knowledge/standards.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`

</knowledge>
