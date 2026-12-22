# Slots

- A slot is one place for a worker on one machine. It has an agent id, a harness, a model, a vendor and one lasting terminal.
- The runner of a machine makes its slots from the choice of its person: the harness, the model and the count of workers. A person makes the choice at the start of the runner.
- A single-job slot runs the sweep, the watch, the polish or the heal pass. One pass of one job runs at a time over all machines: the runner that holds the lease of the job starts it.

## The scheduler

- The scheduler owns the capacity of the team: which slots run, and when. The scheduler is the runner of each machine, and the person who starts and stops it. It is no agent and no responsibility.
- Only the runner starts a run. No agent starts, wakes or restarts a worker.
- The runner starts at most one run of one slot at one time. There is no queue: the next run of a slot starts when the slot is free and its terminal holds an idle shell.
- A runner that a person stopped starts no run, also when its slots have pickable work. Pickable work does not start a runner. It stays stopped until a person starts it again.
- Only a person changes the slots of a machine, or an agent with an authorization of a person: `ai-sdlc/common-knowledge/staffing/staffing-changes.md`.

<setup>

- `ai-sdlc/repository/setup/runner.md`

</setup>
