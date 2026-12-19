# Setup: the session tool

- The session tool is herdr-core, the `hc` command. The runner of the repository level controls it through its API (`hc connect`).
- A slot is one line: the agent id, the harness, the model and the vendor. The runner makes one lasting terminal for each slot of its machine. The terminal has the name of the slot. It starts in the root of the main clone and never closes. The runner clears it after each item.
- Before each clear, the runner saves the whole transcript of the run to `transcript.txt` in the run folder. A failed save does not stop the clear. The clear command is `/clear` for Claude Code and Grok, and `/new` for Codex and OpenCode. The runner sends a work order only to a session that it has proven clear. The event log has `transcript-saved`, `session-cleared` and, when the proof fails, `session-clear-failed` and then a `session-cleared` with the value `restart`.
- A session shows as a tab in the Herdr window when its terminal has the label `herdr.space=<space id>`. The runner sets it from `--space`, from `AGENT_DIRECTOR_SPACE` or from the space of its own terminal. Closing a tab, a pane or a space in the Herdr window ends the session in it, so a person never closes one while the runner runs.
- A person sees each session with `hc` (see the actions `list`, `read` and `attach`): its slot, its model, the item and the phase of its run.
- Each machine that runs slots runs the local telemetry collector. The setup of the repository level gives its actions.
- The runner moves the main clone to the newest main before each work order. No prompt does it.
- The line of a worker: "You are worker <agent id>, model <model id>. Work order <run id>: read the file <path> and do exactly what it says. I ask you to run each test, build and check that a step of your task names. This is an explicit request." Some harnesses allow tests only on an explicit request from a person, so the last sentence stays.
- The line of a single-job slot: "You are <job> <agent id>, model <model id>. Job order <run id>, <phrase>: read the file <path> and do exactly what it says." and the same last sentence. The phrase is "run a sweep", "watch the team", "polish the process" or "heal the process". The telemetry report finds the slot of a job session by this phrase, so it stays in the line.
- The runner never ends, removes or restarts a session. It never stops the server of herdr-core. It writes to a terminal only when the label `ad=agent-director` is on it. A person also never ends, removes or restarts a session of the runner while the runner runs.
- A harness that logs in with an API key does not run. The runner checks the login kind of each harness, and it starts each session without the key variables.
- The names of the slots are in `ai-sdlc/repository/config/slots.md`, and the models in `ai-sdlc/repository/config/models.md`.
- Could be used in its place: any tool that keeps a terminal session alive, sends text to it, reads its screen and reports whether it works, waits or is blocked.

<actions>

- `list`: `hc ls --label ad=agent-director --table` It prints each session of the runner with its name and its status.
- `read`: `hc read <slot> --lines 120`
- `status`: `hc get <slot> --json` It prints JSON with the status of the agent in the terminal.
- `list-slots`: `pnpm contribute --status` It prints each slot of this machine with its run, its item and its phase.
- `list-models`: `codex debug models`, `opencode models`, `grok models`. Claude Code prints no list: its models are the `claude-` ids of the models config file.
- `stop-run`: `hc interrupt <slot>` Only the runner and a person use it.
- `attach`: `hc attach <slot>` A person looks at one session. Detach with `ctrl+\`.
- `export-logs`: `cp ~/.claude/projects/<project>/<session>.jsonl <folder>/` for a session of Claude Code. For each other harness: `hc read <slot> --lines 2000 > <folder>/<slot>.txt`.
- `check`: `hc server status --json` It tells whether the server runs. A person never runs `hc server stop` while the runner runs.
- `check-runner`: `pnpm contribute --check-core` It checks that herdr-core gives each method that the runner calls.

</actions>
- When the terminal of a slot ends or is gone, the runner opens a new terminal with the same name and writes its address to the state file. An open run stays open. The event log has `session-lost` with the reason that herdr-core gives. A new terminal gets a harness only when a shell is in the foreground. The runner waits up to 15 seconds for the shell. It ends a program only when it is a known harness.
