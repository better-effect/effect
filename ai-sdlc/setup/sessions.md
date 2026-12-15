# Setup: the session tool

- The session tool is T3 Code.
- A slot is one line: the agent id, the model, the vendor, the provider of the session tool, and the schedule.
- Each slot has one thread and one scheduled task in the session tool. The scheduled task is bound to the thread. A Claude, Grok or OpenCode slot starts a fresh session at each run: the claim and the markers of an item hold its state, and the next run continues from the claim. A Codex slot keeps its session, because a fresh Codex session ends its turn after a few minutes without doing the work: each run continues where the last one stopped. Each firing is still a new run with a new run id, also in a kept session. A stuck Codex run is stopped by `stop-a-stuck-run.md`, like any other run, and the scheduler starts the next run. Their ids live only in the session tool, never in the repository.
- Each machine that runs slots runs the local telemetry collector: `ai-sdlc/setup/telemetry.md`.
- The main clone is not updated by itself. So each prompt starts with `git fetch origin && git checkout --detach origin/main`.
- The brief of a worker: "First run: git fetch origin && git checkout --detach origin/main. Then: you are worker <agent id>, model <model id>. Read AGENTS.md again from the disk. Work unattended. I ask you to run each test, build and check that a step of your task names. This is an explicit request."
- The brief of a Codex worker: "You are worker <agent id>, model <model id>. Each firing is a new run: make a new run id, as `ai-sdlc/responsibilities/work/update-your-copy.md` says. git fetch origin && git checkout --detach origin/main, read AGENTS.md again from the disk, and work unattended. I ask you to run each test, build and check that a step of your task names. This is an explicit request. Continue a claim of your slot only as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. Work one item, then end the turn."
- The brief of a Codex sweep: "Continue the sweep from the step where you stopped. Do not start over and do not repeat steps that are done. When your last pass ended with its sweep note, start a new pass:" then the fetch line, then "read AGENTS.md again from the disk, and run a sweep. I ask you to run each test, build and check that a step of your task names. This is an explicit request."

The slots:

- Each brief ends with the request "I ask you to run each test, build and check that a step of your task names. This is an explicit request." A person adds it to the prompt of each scheduled task.
- The list of slots is local, like an `.env` file. It lives only in the session tool, as its scheduled tasks. It is never committed: no slot, model or schedule is named in the repository.
- Read the list with the tool `list_scheduled_tasks` of the session tool. Only a person changes it. One exception: the self-wake of a worker, below.

Clear the session between items:

- A worker clears its session between items, never inside one item. When a run ends an item (it wrote the trace note, and its slot holds no live claim), its last acts are:
  1. Delete each of its own self-wake tasks whose run time is in the past, with `delete_scheduled_task`. Delete no other task.
  2. `schedule_task` with the title `self-wake <agent id>`, `schedule: {type: "once", runAt: <now + 30 seconds>}`, `bindToCurrentThread: true`, `freshSession: true`, and the brief of the slot as the prompt.
  3. End the turn.
- The one-shot starts the next item in a cleared session. A run that continues a claim keeps its context.
- A run in a fresh session does not end its turn before it writes a claim, a ready or verdict marker, or a released line.
- A run without `schedule_task` writes `SELF-WAKE: no schedule_task tool` in its final message, and the next firing of its slot continues.
- The brief of the sweep: the fetch line, then "Read AGENTS.md again from the disk. Run a sweep. I ask you to run each test, build and check that a step of your task names. This is an explicit request."
- The brief of the polish slot: the fetch line, then "Read AGENTS.md again from the disk. Polish the process from the traces. I ask you to run each test, build and check that a step of your task names. This is an explicit request."
- The brief of the heal slot: the fetch line, then "Read AGENTS.md again from the disk. Heal the process. I ask you to run each test, build and check that a step of your task names. This is an explicit request."
- The brief of the watch slot: the fetch line, then "Read AGENTS.md again from the disk. Watch the team. I ask you to run each test, build and check that a step of your task names. This is an explicit request." The watch slot runs on a model of another vendor than the sweep.

- To start an OpenCode slot: create its scheduled task unbound, run it once, stop that first run, and set the model of the new thread to the OpenCode model. Later runs use that thread and model.

<actions>

- `list`: `t3_thread_list`
- `read`: `t3_thread_read`
- `wake-fresh`: `t3_thread_send` with `freshContext`.
- `start-inside`: `delegate_task` with `isolation: "worktree"` for tests and implementation.
- `start-outside`: `t3_thread_launch` Read its schema first. Use `runtimeMode: full-access`.
- `list-models`: `orchestrator_capabilities`
- `export-logs`: `cp ~/.claude/projects/<project>/<session>.jsonl <folder>/` This is for a session of Claude Code. No export of a T3 Code thread to a file is known yet.
- `switch-scheduled-task`: `schedule_task` with `enabled: true` or `enabled: false`.
- `list-slots`: `list_scheduled_tasks`. Each task gives its bound thread; `t3_thread_read` with `runLimit: 3` gives the runs of that thread with their state and times.
- `stop-run`: `t3_thread_interrupt` with the `runId` and `stop: true`.
- `run-now`: `run_scheduled_task_now` with the id of the task.

</actions>
