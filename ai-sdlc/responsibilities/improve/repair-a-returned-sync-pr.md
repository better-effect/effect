# Repair a returned sync PR

<when>

- A sync tracking issue has no state, and its newest marker is "sync return".

</when>

<do>

- Merge the main branch into the sync branch.
- Regenerate the mirror when Drive changed.
- Answer each review finding and each PR comment.
- When the decision index exists, also when Drive did not change: compare the whole diff of the sync PR with the updated base. Add each missing source link of a new decision id, on the page of each module and under each feature that it applies to. Keep the links of pending decision issues. Remove only the stale additions of this sync.
- When the decision index exists: run <action>build:test-project</action> for the project of the sync test on the repaired contents. Push only when it passes.
- Run <action>build:preflight</action>. Push.
- Move the tracking issue back to code review.

</do>

<do-not>

- Do not rebase. Do not force push.

</do-not>

<then>

- Next state: code review. A returned sync PR comes before a new sync.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/review/sync-pr.md`
- `ai-sdlc/common-knowledge/commands/merge-main.md`
- `ai-sdlc/common-knowledge/commands/preflight.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/labels.md`
- `ai-sdlc/repository/knowledge/sources.md`

</knowledge>
