# Slots

- A slot is one place for a worker. The list of slots is in the setup file of the session tool.
- A slot has an agent id, a model, a vendor, a schedule, a session and a scheduled task.
- The scheduled task of a slot starts a fresh session with the brief of the slot.
- When the last session of the slot still runs, the next start waits in a queue behind it. It runs as soon as that session ends.
- No agent starts, wakes or restarts a worker. The list of slots does that work.
- Only a person changes the list of slots, or an agent with an authorization of a person: `ai-sdlc/common-knowledge/staffing/staffing-changes.md`.
- The sweep has its own slot. So has the heal task.

<setup>

- `ai-sdlc/setup/sessions.md`

</setup>
