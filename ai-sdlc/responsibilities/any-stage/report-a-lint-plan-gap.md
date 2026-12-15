# Report a lint plan gap

<when>

- The plan is approved.
- The changed-lint check reports findings in a touched file that the plan does not list.

</when>

<do>

- Post the <fact>tracker.markers:lint-plan-gap</fact> marker with the files.
- Keep the branch and the PR. Convert the PR to draft.
- Release the claim.

</do>

<then>

- Next state: plan. This wins over the normal plan gap.
- Skip the rest of the list that sent you.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/repository/knowledge/commands/changed-lint.md`
- `ai-sdlc/repository/knowledge/migration/convert-on-touch.md`

</knowledge>
