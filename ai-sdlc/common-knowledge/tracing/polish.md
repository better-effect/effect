# Polish

- The <fact>tracker.markers:polish</fact> marker on the polish issue keeps the state. Nothing else does. Find the notes with <action>tracker:list-new-traces</action>, from the `until` time of the newest marker.
- A cause in code or tools is not a process fix. File an issue for it.
- When no polish issue is open, file one like the newest closed one: label `kind:process-polish`, the same title, and a body that names the earlier issue and its PR.
- The branch of a new process PR is `docs/polish-<YYYY-MM-DD>-<HHMM>` (UTC), in a worktree under `.worktrees/`.
- One open process PR at a time. A person's merge approves the fixes.

<setup>

- `ai-sdlc/setup/tracker.md`

</setup>
