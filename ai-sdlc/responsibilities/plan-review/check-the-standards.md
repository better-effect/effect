# Check the standards of a plan

<when>

- You review a plan.

</when>

<do>

- Look for standards rows that the plan missed for the surfaces that it touches.
- Report a missed mandatory row.
- Report a read of a caller object that the plan does not cover for a proxy, a getter that throws, or a value that changes between two reads (PC-053).
- Check that each new API, error and lint message passes the test "an agent can read it".

</do>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-shape.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/standards.md`
- `ai-sdlc/common-knowledge/planning/names-an-agent-can-read.md`

</knowledge>
