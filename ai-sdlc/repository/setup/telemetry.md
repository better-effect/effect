# Setup: the telemetry

- Each machine that runs slots has one local OpenTelemetry Collector. It listens on `127.0.0.1:4317` and `127.0.0.1:4318` only, and it writes to `~/.better-effect/otel/`. Nothing leaves the machine.
- A person installs it: `ai-sdlc/humans-readme/telemetry.md`.
- Two tools read it. They call no model and they change nothing. Read their output. Never read the files of the collector yourself: the traces grow by about 2 GB in an hour.
- `otel-report` gives one row for each session: its slot, its state (`tool <name>`, `model` or `idle`), and its verdict (`OK`, `HUNG-TOOL`, `HUNG-MODEL` or `PROVIDER-ERRORS`).
- `worker-report` joins each session to its worker, issue, PR and worktree. It adds the verdicts `DIED`, `UNCOMMITTED`, `UNPUSHED`, `GIT-BROKEN`, `CLAIM-WITHOUT-WORKER`, `QUEUED-BEHIND-FAILED-RUN` and `FAILED-AT-START`. Its last line names each source as `ok` or `no-data`. The source `director` is the state file of the runner of this machine: it joins each slot to its run, issue, PR and worktree with no guess.
- A source that a tool cannot read gives `no-data`. `no-data` is no verdict: the fallback limit decides.
- A row of `worker-report` with no worker is a worktree with changes that no claim owns. It belongs to no slot.

<actions>

- `check`: `bash tools/scripts/setup-otel.sh --check` Each line starts with `OK`, `FAIL` or `SKIP`.
- `uninstall`: `bash tools/scripts/setup-otel.sh --uninstall` Only a person runs it.
- `report`: `node --conditions=@better-effect/source ze-factory/adapters/telemetry/src/main.ts --process-folder ai-sdlc --process-entry AGENTS.md --window 120` Run it from the root of the main clone. When it fails because it cannot resolve a workspace package, for example `@better-effect/tools-process-docs`, a new dependency is not linked in the main clone yet: run <action>build:install</action> in the main clone and run the report again. Add `--slot <agent id>` for one slot with its slow split and the process files that it read. Add `--json` for all fields.
- `workers`: `node --conditions=@better-effect/source ze-factory/apps/worker-report/src/main.ts --window 120` Run it from the root of the main clone. Add `--slot <agent id>` or `--issue <n>` for one row with its worktree and its changed files. It takes about 20 seconds.
- `self-check`: `node --conditions=@better-effect/source <root of the main clone>/ze-factory/apps/worker-report/src/main.ts --self` The runner runs it in the worktree of a run, from its root, before the release. Never in the main clone or in a scratch worktree. A run with no worktree skips it, and the trace note says `self-check: no worktree`. It prints `clean` and ends with 0, or it prints the files that are not committed and the count of commits that are not pushed, and ends with 1.
- `read-usage`: `node --conditions=@better-effect/source ze-factory/adapters/telemetry/src/main.ts --process-folder ai-sdlc --process-entry AGENTS.md --window <minutes since the start of the run, rounded up> --slot <agent id> --json` The runner runs it at the end of each run. The newest session of the slot holds `counts.tokensIn`, `counts.tokensOut` and `counts.cost`. The counts cover only the events in the window. A kept session holds the earlier runs of the slot too, and a wider window adds their tokens to yours.

</actions>
