# Check the criteria

<when>

- You review a plan.

</when>

<do>

- Check that each criterion has the form Given, When, Then, and that a test can check it.
- Check that the criteria cover the valid, the invalid and the exceptional paths.
- Check that one criterion covers the callers that did not change.
- Report a shim, an alias or an overload that only avoids a break.

</do>

<do-not>

- Do not report a break of existing callers. It is allowed.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-file-list.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/repository/knowledge/scope/breaking-changes-are-allowed.md`

</knowledge>
