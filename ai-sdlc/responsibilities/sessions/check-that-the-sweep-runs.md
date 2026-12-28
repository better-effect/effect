# Check that the sweep runs

<when>

- The watch runs.

</when>

<do>

- Check that the sweep log has a sweep note younger than the limit.
- Check that the job lease lines in `inputs/team-state.json` hold a live lease of the sweep job, of the triage job, of the heal job and of the polish job.
- When the note is too old, or no lease of a job is live: name the gap in the watch note. A runner that waits for a job takes the lease over by itself.
- Log what you found.

</do>

<do-not>

- Do not start a sweep, and do not take its lease. Only a runner starts a pass of a job.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/team-tools/slots.md`
- `ai-sdlc/common-knowledge/staffing/observer-reports.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>
