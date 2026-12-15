# Stop a stuck run

<when>

- The watch runs. Or a sweep runs and the newest watch note is older than <fact>limits:watch</fact> allows.

</when>

<do>

- List the slots and the runs of each with <action>sessions:list-slots</action>. A sweep looks at the watch slot only.
- Read the verdicts of the slots with <action>telemetry:workers</action>.
- A slot is stuck when its row holds `HUNG-TOOL`, `HUNG-MODEL` or `DIED`.
- When the row of a slot is missing, or the last line names telemetry or processes as `no-data`: the slot is stuck when its active run has no new item for <fact>limits:silent-run</fact>.
- A slot is also stuck when its newest run is queued past <fact>limits:queued-run</fact>, or its active run is stuck past <fact>limits:active-run</fact>.
- A slot is also stuck when its task is enabled and its newest run failed, and no run of it started for two intervals of its schedule.
- A slot is also stuck when its task is enabled and no run of it started for three intervals of its schedule, whatever the state of its newest run. The session tool can stop starting the runs of an enabled task while its next run time still moves: three slots started no run for 7 hours (#3425, 15 Dec). A slot without a run looks idle, so count the started runs.
- A slot whose row holds `PROVIDER-ERRORS` is never stuck, whatever the other rules say. Do not stop its run. Name the vendor and the status in the watch note.
- For a stuck active run: stop it with <action>sessions:stop-run</action>. Its claim stays. Its lease runs out, and the next run of the slot takes it over.
- For a stuck queued run: stop it with <action>sessions:stop-run</action> too.
- Start no run. The scheduler starts the next run of the slot at its next firing.
- A stuck slot with no active or queued run has nothing to stop. Name it in the watch note as a gap of the scheduler: the slot, its last run and the time of its last start.
- Stop the runs of one slot at most once in one watch. When a run of the same slot was stopped in each of the last three watch notes, do not stop it again: name it in the watch note as a slot that stays stuck.
- Log each stop in the watch note: the slot, the run, its state, its age, and the verdict that led to it.

</do>

<do-not>

- Do not change the prompt, the model, the schedule or the thread of a slot.
- Do not start a run, and do not wake or message a session. Only the scheduler starts runs.
- Do not add, remove or switch a slot. Only a person changes the list of slots.
- Do not stop a run whose slot holds a claim with a beat younger than <fact>limits:silence</fact>.
- Do not free a claim.

</do-not>

<then>

- Next state: the same.
- Go back to your task.

</then>

<knowledge>

- `ai-sdlc/common-knowledge/team-tools/sessions.md`
- `ai-sdlc/common-knowledge/team-tools/slots.md`
- `ai-sdlc/common-knowledge/staffing/observer-reports.md`
- `ai-sdlc/common-knowledge/tracker/markers.md`
- `ai-sdlc/common-knowledge/limits.md`
- `ai-sdlc/common-knowledge/permissions/roles-and-permissions.md`

</knowledge>

<setup>

- `ai-sdlc/setup/telemetry.md`
- `ai-sdlc/setup/sessions.md`

</setup>
