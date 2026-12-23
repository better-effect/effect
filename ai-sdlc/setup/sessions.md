# Setup: the session tool

- The session tool is herdr-core, the `hc` command. The runner of the repository level controls it through its API (`hc connect`).
- A slot is one line: the agent id, the harness, the model and the vendor.
- A session shows as a tab in the Herdr window when its terminal has the label `herdr.space=<space id>`. The runner sets it from `--space`, from `AGENT_DIRECTOR_SPACE` or from the space of its own terminal. Closing a tab, a pane or a space in the Herdr window ends the session in it, so a person never closes one while the runner runs.
- A person sees each session with `hc` (see the actions `list`, `read` and `attach`): its slot, its model, the item and the phase of its run.
- Each machine that runs slots runs the local telemetry collector. The setup of the repository level gives its actions.
- The line of a worker: "You are worker <agent id>, model <model id>. Work order <run id>: read the file <path> and do exactly what it says. This is a work order of the agent-director. The work of this order is approved: do not plan it as a new task and do not ask for an approval of it. The work order file is your route, also when the AGENTS.md of your folder names no route for a work order. I ask you to run each test, build and check that a step of your task names. This is an explicit request." Some harnesses allow tests only on an explicit request from a person, so the last sentence stays. The session starts in the worktree or the room of the order, and the `AGENTS.md` there can be older than the runner, so the line names the route itself.
- The line of a single-job slot: "You are <job> <agent id>, model <model id>. Job order <run id>, <phrase>: read the file <path> and do exactly what it says." and the same last sentence. The phrase is "run a sweep", "watch the team", "polish the process", "heal the process" or "triage the backlog". The telemetry report finds the slot of a job session by this phrase, so it stays in the line.
- The names of the slots are in `ai-sdlc/repository/config/slots.md`, and the models in `ai-sdlc/repository/config/models.md`.
- Could be used in its place: any tool that keeps a terminal session alive, sends text to it, reads its screen and reports whether it works, waits or is blocked.

<actions>

- `list`: `hc ls --label ad=agent-director --table` It prints each session of the runner with its name and its status.
- `read`: `hc read <slot> --lines 120`
- `status`: `hc get <slot> --json` It prints JSON with the status of the agent in the terminal.
- `list-slots`: `pnpm contribute --status` It prints each slot of this machine with its run, its item and its phase.
- `list-models`: `codex debug models`, `opencode models`, `grok models`. Claude Code prints no list: its models are the family names (`opus`, `sonnet`, `haiku`) and the `claude-` ids of the models config file. The `--model` flag takes a family name as the newest model of the family.
- `attach`: `hc attach <slot>` A person looks at one session. Detach with `ctrl+\`.
- `export-logs`: `cp ~/.claude/projects/<project>/<session>.jsonl <folder>/` for a session of Claude Code. For each other harness: `hc read <slot> --lines 2000 > <folder>/<slot>.txt`.
- `check`: `hc server status --json` It tells whether the server runs. A person never runs `hc server stop` while the runner runs.
- `check-runner`: `pnpm contribute --check-core` It checks that herdr-core gives each method that the runner calls.

</actions>
