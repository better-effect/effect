# Fix what the traces show

<when>

- A polish pass starts.

</when>

<do>

- Read the "trace" notes newer than the newest <fact>tracker.markers:polish</fact> marker.
- For each guess, search or stop, fix the named file so the next agent needs no guess. At most five fixes.
- Run the process check. Push to the open process PR, or open one.
- Post one <fact>tracker.markers:polish</fact> marker: the time of the newest trace read, and each fix with its trace link.

</do>

<do-not>

- Do not change anything outside `AGENTS.md` and `ai-sdlc/`.
- Do not fix what models never decide. Ask a person.
- Do not merge.

</do-not>

<then>

- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/repository/config/models.md`
- `ai-sdlc/common-knowledge/tracing/polish.md`
- `ai-sdlc/common-knowledge/healing/rule-changes.md`
- `ai-sdlc/common-knowledge/decisions/what-models-never-decide.md`
- `ai-sdlc/common-knowledge/commands/process-docs-check.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
