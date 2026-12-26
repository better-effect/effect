# Check the criteria

<when>

- You review a plan.

</when>

<do>

- Check that a test or one named command can check each criterion. When it cannot, that is a critical finding.
- Check that each criterion has the form Given, When, Then. A criterion that lacks only the When, and that a test can check, is no critical finding in any round: write the full text in one line of the verdict.
- Check that the criteria cover the valid, the invalid and the exceptional paths.
- Go through the tables Hostile input, Input forms, Near misses and Interruptions of `ai-sdlc/common-knowledge/planning/plan-sections.md`, all rows, in the first round. Put all missing rows of one table into one finding. It is critical when the planned code gives a wrong result for a missing row. A missing table with no wrong result is not critical.
- Check that one criterion covers the callers that did not change.
- Report a shim, an alias or an overload that only avoids a break and stays after GREEN. A backbone type that takes both shapes is no finding when the plan says that GREEN removes the old shape.

</do>

<do-not>

- Do not report a break of existing callers. It is allowed.

</do-not>

<then>

- Next: `ai-sdlc/responsibilities/plan-review/check-the-file-list.md`.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/planning/plan-sections.md`
- `ai-sdlc/repository/knowledge/scope.md`

</knowledge>
