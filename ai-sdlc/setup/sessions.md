# Setup: the session tool

- The session tool is T3 Code.
- A slot is one line: the agent id, the model, the vendor, the provider of the session tool, and the schedule.
- Each slot has one thread and one scheduled task in the session tool. The scheduled task is bound to the thread. A Claude, Grok or OpenCode slot starts a fresh session at each run: the claim and the markers of an item hold its state, and the next run continues from the claim. A Codex slot keeps its session inside one item, because a fresh Codex session ends its turn after a few minutes without doing the work: each run of the item continues where the last one stopped. When the item ends, the last step of the item clears the session, as for every slot that keeps its session. The session tool gives `schedule_task` with `freshSession` to every harness, Codex included. Each firing is still a new run with a new run id, also in a kept session. A stuck Codex run is stopped by `stop-a-stuck-run.md`, like any other run, and the scheduler starts the next run. Their ids live only in the session tool, never in the repository.
- Each machine that runs slots runs the local telemetry collector. The setup of the repository level gives its actions.
- The main clone is not updated by itself. So each prompt starts with `git fetch --prune origin && git checkout --detach origin/main`.
- Each brief of each slot ends with the test request: "I ask you to run each test, build and check that a step of your task names. This is an explicit request." Some harnesses allow tests only on an explicit request from a person, and a run without the request stops at a step that needs tests.
- The brief of a worker: "First run: git fetch --prune origin && git checkout --detach origin/main. Then: you are worker <agent id>, model <model id>. Read AGENTS.md again from the disk. Work unattended."
- The brief of a Codex worker: "You are worker <agent id>, model <model id>. Each firing is a new run: make a new run id, as `ai-sdlc/responsibilities/work/update-your-copy.md` says. git fetch --prune origin && git checkout --detach origin/main, read AGENTS.md again from the disk, and work unattended. Continue a claim of your slot only as `ai-sdlc/common-knowledge/claiming/runs-and-slots.md` says. Work one item, then end the turn."
- The brief of a Codex sweep: "Continue the sweep from the step where you stopped. Do not start over and do not repeat steps that are done. When your last pass ended with its sweep note, start a new pass:" then the fetch line, then "read AGENTS.md again from the disk, and run a sweep."

The slots:

- The names of the slots are in `ai-sdlc/repository/config/slots.md`, and the models in `ai-sdlc/repository/config/models.md`. The schedule of each slot lives only in the session tool, as its scheduled tasks.
- Read the list with the tool `list_scheduled_tasks` of the session tool. Only a person changes it. One exception: a worker adds and deletes its own self-wake tasks (actions `self-wake` and `delete-task` below).

- The brief of the sweep: the fetch line, then "Read AGENTS.md again from the disk. Run a sweep."
- The brief of the polish slot: the fetch line, then "Read AGENTS.md again from the disk. Polish the process from the traces."
- The brief of the heal slot: the fetch line, then "Read AGENTS.md again from the disk. Heal the process."
- The brief of the watch slot: the fetch line, then "Read AGENTS.md again from the disk. Watch the team." The watch slot runs on a model of another vendor than the sweep.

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
- `list-own-self-wakes`: `list_scheduled_tasks`, then keep the tasks titled `self-wake <agent id>` whose run time is in the past.
- `delete-task`: `delete_scheduled_task` with the id of the task.
- `self-wake`: `schedule_task` with the title `self-wake <agent id>`, `schedule: {type: "once", runAt: <now + 30 seconds, ISO time>}`, `bindToCurrentThread: true`, `freshSession: true`, and the prompt of the run that ends as the prompt.

</actions>
