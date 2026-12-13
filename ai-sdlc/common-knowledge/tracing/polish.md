# Polish

- The <fact>tracker.markers:polish</fact> marker on the polish issue keeps the state. Nothing else does. Find the notes with <action>tracker:list-new-traces</action>, from the `until` time of the newest marker.
- A cause in code or tools is not a process fix. File an issue for it. Give it the <fact>tracker.labels:priority-p2</fact> label and no stage label (<fact>tracker.labels:backlog</fact>). The sweep takes it in.
- When no polish issue is open, file one like the newest closed one: label `kind:process-polish`, the same title, and a body that names the earlier issue and its PR.
- The branch of a new process PR is `docs/polish-<YYYY-MM-DD>-<HHMM>` (UTC), in a worktree under `.worktrees/`.
- One open process PR at a time. A person's merge approves the fixes.
- The polish issue never gets a stage label or a priority label. Workers do not pick it. When it has one, remove it.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
