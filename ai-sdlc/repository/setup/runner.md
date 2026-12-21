# Setup: the runner

- The runner is the agent-director: the packages under `ze-factory`. Its entry is `ze-factory/apps/cli`. The root script `contribute` starts it with the config file `tools/config/agent-director/agent-director.json`.
- It runs on the machine of a person. A person starts it and stops it. One runner runs on one machine at a time.
- Its home folder is `~/.better-effect/agent-director`, or the value of `AGENT_DIRECTOR_HOME`. It holds the answer file, the state file, the lock file, the stop file and the event log. Nothing of it is in the repository.
- The run folder of a run is `ai-sdlc-scratchpad/<run id>` in the admin folder of the main clone, the folder that the runner makes for the run. It holds the work order, the inputs, the body files, the result file and the logs.
- The exit codes: 0 a stop with no live claim, or a dry run or a status that ended; 1 a check of the machine failed and nothing started; 2 usage; 3 no "go"; 4 a fault after "go", after the stop; 5 another runner runs on this machine; 130 a second interrupt during the stop now, and the printed line names each claim that can still be live.
- The runner talks to herdr-core through its API. The command that opens the API is `hc connect`. A person names another command with `--hc "<command>"` or with the variable `AGENT_DIRECTOR_HC`.
- The Herdr window shows a session as a tab only when its terminal has the label `herdr.space=<space id>`. The runner sets this label on each slot terminal that it opens or reuses. A person names the space with `--space <id>` or with the variable `AGENT_DIRECTOR_SPACE`. When neither is set, the runner reads the label from the terminal that runs it (`HC_TERMINAL_ID`). With no space the sessions stay hidden, and the summary before "go" says so. Closing a tab, a pane or a space in the Herdr window ends the session in it. A person never closes them while the runner runs.
- At each start, the runner checks the telemetry with the command of the key `telemetryCheck` of the config file. When the collector or a harness that the runner can use fails the check, the runner runs the command of the key `telemetrySetup`, before it starts a session, and checks again. When the check still fails, the runner stops and names `ai-sdlc/humans-readme/telemetry.md`. With `--dry-run` it only says what it would enable. The summary before "go" names an enable step that changed a setting.
- The state file has a version. A state file of an older runner (version 1) is refused with a message. A person removes the file when no runner runs, or starts the runner with a new `AGENT_DIRECTOR_HOME`.
- The runner refuses to start when `NX_WORKSPACE_ROOT_PATH` is set: every Nx run of a worktree would then build the clone that the variable names. A session, a gate, a prepare step and every command of the runner start without that variable, without the `CLAUDECODE` and `CLAUDE_CODE_*` variables and without `GH_TOKEN` and `GITHUB_TOKEN`. The gates and the prepare steps also run without a gh login and cannot push. Only the red scope check gets a token, and it runs from the main clone.
- Each line for the person starts with the slot or with `contribute:`. A failed check ends with its fix.
- Could be used in its place: any program that picks and claims by the same claim protocol, makes the work order, starts the sessions in the session tool and does the effects of the result file.

<actions>

- `start`: `pnpm contribute` It asks the questions only when no saved answer fits, prints the summary, and starts after "go".
- `setup`: `pnpm contribute --setup` It asks each question again.
- `dry-run`: `pnpm contribute --dry-run` The checks, the pick and the checks before a claim. It prints the work orders that it would make, writes nothing to the tracker and starts no session.
- `status`: `pnpm contribute --status` It prints each slot of this machine with its run, its item and its phase.
- `stop`: `pnpm contribute --stop` From another terminal: no new pick, and each running run ends by itself. A first `ctrl+c` in the terminal of the runner does the same.
- `stop-now`: `pnpm contribute --stop now` Each run stops now and releases its claim with the reason `stopped`. A second `ctrl+c` does the same.
- `start-with-items`: `pnpm contribute --first <n>[,<n>]` The runner takes these items first, when a slot may work them.
- `start-limited`: `pnpm contribute --only <n>[,<n>] --max-items <n> --max-items-per-slot <n> --max-minutes <n> --max-prs <n>` Each flag works alone too. `--only` is the allow list of the pick.
- `one-item`: `pnpm contribute --once` The runner stops after the first finished run.
- `start-with-jobs`: `pnpm contribute --jobs <job>[,<job>]` The jobs are `sweep`, `watch`, `polish` and `heal`.
- `start-on-ref`: `pnpm contribute --base-ref <ref>` The main clone stands on this ref in place of `origin/main`, for the process files and the code of the runner. The ref may be a sha. The runner pins the sha of the ref at "go", and the main clone stays on that sha for the whole run.
- `start-states`: `pnpm contribute --states <state>[,<state>]` The slots claim only items in these stages: `plan`, `plan-review`, `red`, `red-review`, `green`, `code-review`, `merge` and `decide`. An item that moves to another stage is not claimed again in that run.
- `check-session-tool`: `pnpm contribute --check-core` It checks that herdr-core gives each method that the runner calls.
- `stop-all`: add the line `STOP CONTRIBUTE` to the body of the open sweep log. Each runner of each machine drains and holds. `STOP CONTRIBUTE <prefix>` stops one machine. Only a person writes the line.

</actions>
