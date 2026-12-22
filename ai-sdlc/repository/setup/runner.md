# Setup: the runner

- The runner is the agent-director: the packages under `ze-factory`. Its entry is `ze-factory/apps/cli`. The root script `contribute` starts it with the config file `ze-factory/config/ze-factory.json`.
- It runs on the machine of a person. A person starts it and stops it. One runner runs for each home folder. Two home folders may run two runners on one machine.
- Its home folder is `~/.better-effect/agent-director`, or the value of `AGENT_DIRECTOR_HOME`. It holds the answer file, the state file, the lock file, the stop file and the event log. Nothing of it is in the repository.
- The run folder of a run is `ai-sdlc-scratchpad/<run id>` in the admin folder of the main clone, the folder that the runner makes for the run. It holds the work order, the inputs, the body files, the result file and the logs.
- The exit codes: 0 a stop, and the printed line names each claim that can still be live, or a dry run or a status that ended; 1 a check of the machine failed and nothing started; 2 usage; 3 no "go"; 4 a fault after "go", after the stop, or an invalid state file before go; 5 another runner runs with this home folder; 75 a newer runner or newer process files on main, which the supervisor starts again; 130 a third signal during the stop now. A fourth signal kills the runner, and the shell shows 137. `ze-factory/docs/runner/start-and-stop.md` has the rest.
- `pnpm contribute` is a supervisor. It starts the runner as a child and starts it again with a growing wait after a fault, a crash or exit 75. It ends with a stop of a person (a signal, `--stop`, a cap) and with the exit codes 0, 5 and 130. A restart asks nothing and reuses the saved answer. Nothing is installed outside the repository and the home folder.
- The runner talks to herdr-core through its API. The command that opens the API is `hc connect`. A person names another command with `--hc "<command>"` or with the variable `AGENT_DIRECTOR_HC`.
- The Herdr window shows a session as a tab only when its terminal has the label `herdr.space=<space id>`. The runner sets this label on each slot terminal that it opens or reuses. A person names the space with `--space <id>` or with the variable `AGENT_DIRECTOR_SPACE`. When neither is set, the runner reads the label from the terminal that runs it (`HC_TERMINAL_ID`). With no space the sessions stay hidden, and the summary before "go" says so. Closing a tab, a pane or a space in the Herdr window ends the session in it. A person never closes them while the runner runs.
- At each start, the runner checks the telemetry with the command of the key `telemetryCheck` of the config file. When the collector or a harness that the runner can use fails the check, the runner runs the command of the key `telemetrySetup`, before it starts a session, and checks again. When the check still fails, the runner stops and names `ai-sdlc/humans-readme/telemetry.md`. With `--dry-run` it only says what it would enable. The summary before "go" names an enable step that changed a setting.
- The state file has a version. The runner reads versions 2 and 3. A state file of an older or a newer runner, and a state file that is invalid, is refused with a message that ends with the fix: remove the file once no runner runs. A person may also start the runner with a new `AGENT_DIRECTOR_HOME`. A state file of another main clone is refused only when it holds a run or a used session. `ze-factory/docs/runner/state.md` has the rest.
- The runner refuses to start when `NX_WORKSPACE_ROOT_PATH` is set: every Nx run of a worktree would then build the clone that the variable names. A session, a gate, a prepare step and every command of the runner start without that variable, without the `CLAUDECODE` and `CLAUDE_CODE_*` variables and without `GH_TOKEN` and `GITHUB_TOKEN`. The gates and the prepare steps also run without a gh login and cannot push. Only the red scope check gets a token, and it runs from the main clone.
- When GitHub fails at the START line of the sweep log, the start ends with exit 4 before any recovery.
- Each line for the person starts with the slot or with `contribute:`. A failed check ends with its fix.
- Could be used in its place: any program that picks and claims by the same claim protocol, makes the work order, starts the sessions in the session tool and does the effects of the result file.

<actions>

- `start`: `pnpm contribute` It asks the questions only when no saved answer fits, prints the summary, and starts after "go".
- `setup`: `pnpm contribute --setup` It asks each question again.
- `dry-run`: `pnpm contribute --dry-run` The checks of the machine, the pick and the checks before a claim. It takes the lock like a start, so it refuses to run while a runner runs. It prints the work orders that it would make, writes nothing to the tracker and starts no session.
- `status`: `pnpm contribute --status` It prints each slot of this machine with its run, its item and its phase.
- `stop`: `pnpm contribute --stop` From another terminal: no new pick, and each running run ends by itself. A first `ctrl+c` in the terminal of the runner does the same. SIGTERM does the same. SIGHUP does not stop the runner: it goes on and writes its console lines to the event log.
- `stop-now`: `pnpm contribute --stop now` Each run stops now and releases its claim with the reason `stopped`. A second `ctrl+c` does the same. A third one ends the runner within 20 seconds and names each claim that can still be live.
- `start-with-items`: `pnpm contribute --first <n>[,<n>]` The runner takes these items first, when a slot may work them.
- `start-limited`: `pnpm contribute --only <n>[,<n>] --max-items <n> --max-items-per-slot <n> --max-minutes <n> --max-prs <n>` Each flag works alone too. `--max-prs` opens no new pull request after n, and the runner goes on. `--only` is the allow list of the pick.
- `one-item`: `pnpm contribute --once` The runner stops after one run for each slot.
- `start-with-jobs`: `pnpm contribute --jobs <job>[,<job>]` The jobs are `sweep`, `watch`, `polish` and `heal`.
- `start-on-ref`: `pnpm contribute --base-ref <ref>` The main clone stands on this ref in place of `origin/main`, for the process files and the code of the runner. The ref may be a sha. The runner pins the sha of the ref at "go", and the main clone stays on that sha for the whole run.
- `start-states`: `pnpm contribute --states <state>[,<state>]` The slots claim only items in these stages: `plan`, `plan-review`, `red`, `red-review`, `green`, `code-review`, `merge` and `decide`. An item that moves to another stage is not claimed again in that run.
- `check-session-tool`: `pnpm contribute --check-core` It checks that herdr-core gives each method that the runner calls.
- `stop-all`: add the line `STOP CONTRIBUTE` to the body of the open sweep log, or to a comment of a trusted person. Each runner of each machine drains and holds. `STOP CONTRIBUTE <prefix>` stops one machine. Only a person writes the line.

</actions>
