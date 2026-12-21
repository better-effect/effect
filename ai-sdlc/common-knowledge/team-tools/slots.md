# Slots

- A slot is one place for a worker. The list of slots is in the setup file of the session tool.
- A slot has an agent id, a model, a vendor, a schedule, a session and a scheduled task.
- The scheduled task of a slot starts a fresh session with the brief of the slot.
- The sweep has its own slot. So has the heal task.

## The scheduler

- The scheduler owns the capacity of the team: which slots run, and when. The scheduler is the scheduled tasks of the session tool, and the person who changes them. It is no agent and no responsibility.
- Only the scheduler starts a run. No agent starts, wakes or restarts a worker.
- The self-wake of a worker is a one-shot scheduled task of its own slot, as the setup file says. The scheduler starts that run too.
- The scheduler starts at most one run of one slot at one instant. Two firings of the same slot at the same instant start one run.
- When the last run of the slot still runs at a later firing, the next run waits in a queue behind it. It starts as soon as that run ends.
- A disabled slot starts no run, also when its states have pickable work. Pickable work does not enable a slot.
- Only a person changes the list of slots, or an agent with an authorization of a person: `ai-sdlc/common-knowledge/staffing/staffing-changes.md`.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
