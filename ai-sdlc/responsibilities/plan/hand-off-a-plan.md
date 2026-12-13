# Hand off a plan

<when>

- No template placeholder is left.
- Each acceptance criterion maps to at least one test file, unless the plan lists none.
- Each file has a 5W1H block.

</when>

<do>

- Run <action>vcs:changed-since</action> with the Base sha and each file of the plan. For each path that it prints: read the file on origin/main and update its block. Then set Base to the new sha.
- Post the <fact>tracker.markers:plan-ready</fact> marker.
- When RED needs files beyond the usual allowed paths, start the comment with the marker, then put the `red-files` block in that same comment. The block is an HTML comment: the line `<!-- red-files`, then one path per line with no list dash, then the line `-->`.
- Move the issue to plan review.
- Release the claim.

</do>

<then>

- Next state: plan review.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/review/round-number.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/common-knowledge/claiming/claiming-work.md`

</knowledge>
