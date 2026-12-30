# Name a stuck run

<when>

- The watch runs. Or a sweep runs and the newest watch note is older than <fact>limits:watch</fact> allows.

</when>

<do>

- Read the slots and the runs of this machine in the team state file of your job order. Read the verdicts of the sessions in the worker-report part of `inputs/team-state.json`.
- Read the start and end lines of each runner in `inputs/team-state.json`. A runner with a start line and no end line is live.
- The runner of each machine stops the stuck runs of its own slots. So name a run here, and stop none.
- Name a claim whose newest beat is older than <fact>limits:silence</fact> and whose machine posted no end line as a run that stays stuck on that machine.
- Name a live runner whose slots hold no claim with a beat younger than <fact>limits:silence</fact> for <fact>limits:active-run</fact> as a runner that does no work.
- Name a start line with no end line and no beat of its slots for <fact>limits:lease</fact> as a runner that ended with no end line.
- A session whose row holds `PROVIDER-ERRORS` is never stuck. Name the vendor and the status in the watch note.
- Name each run once in one note: the machine, the slot, the item, the age of its newest beat and the verdict that led to it.

</do>

<do-not>

- Do not stop, start, wake or message a session.
- Do not add, remove or change a slot. Only a person changes the slots of a machine, in its runner.
- Do not free a claim. Its lease runs out, and the runner of any machine takes it over.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/slots.md`
- `ai-sdlc/common-knowledge/staffing/observer-reports.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/tracker/tracking-issues.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>

<setup>

- `ai-sdlc/repository/setup/telemetry.md`

</setup>
