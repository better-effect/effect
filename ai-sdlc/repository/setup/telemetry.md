# Setup: the telemetry

- Each machine that runs slots has one local OpenTelemetry Collector. It listens on `127.0.0.1:4317` and `127.0.0.1:4318` only, and it writes to `~/.better-effect/otel/`. Nothing leaves the machine.
- A person installs it: `ai-sdlc/humans-readme/telemetry.md`.
- Two tools read it. They call no model and they change nothing. Neither is a command on the path: run each through its action below. Read their output. Never read the files of the collector yourself: the traces grow by about 2 GB in an hour.
- `otel-report` gives one row for each session: its slot, its state (`tool <name>`, `model` or `idle`), and its verdict (`OK`, `HUNG-TOOL`, `HUNG-MODEL` or `PROVIDER-ERRORS`).
- `worker-report` joins each session to its worker, issue, PR and worktree. It adds the verdicts `DIED`, `UNCOMMITTED`, `UNPUSHED`, `GIT-BROKEN`, `CLAIM-WITHOUT-WORKER`, `QUEUED-BEHIND-FAILED-RUN` and `FAILED-AT-START`. Its last line names each source as `ok` or `no-data`.
- A source that a tool cannot read gives `no-data`. `no-data` is no verdict: the fallback limit decides.
- A row of `worker-report` with no worker is a worktree with changes that no claim owns. It belongs to no slot.

<actions>

- `check`: `bash tools/scripts/setup-otel.sh --check` Each line starts with `OK`, `FAIL` or `SKIP`.
- `uninstall`: `bash tools/scripts/setup-otel.sh --uninstall` Only a person runs it.
- `report`: `node --conditions=@better-effect/source packages/tools/otel-report/src/main.ts --process-folder ai-sdlc --process-entry AGENTS.md --window 120` Run it from the root of the main clone. Add `--slot <agent id>` for one slot with its slow split and the process files that it read. Add `--json` for all fields.
- `workers`: `node --conditions=@better-effect/source packages/tools/worker-report/src/main.ts --window 120` Run it from the root of the main clone. Add `--slot <agent id>` or `--issue <n>` for one row with its worktree and its changed files. It takes about 20 seconds.
- `self-check`: `node --conditions=@better-effect/source <root of the main clone>/packages/tools/worker-report/src/main.ts --self` Run it in your worktree. It prints `clean` and ends with 0, or it prints the files that are not committed and the count of commits that are not pushed, and ends with 1.
- `read-usage`: `node --conditions=@better-effect/source packages/tools/otel-report/src/main.ts --process-folder ai-sdlc --process-entry AGENTS.md --window 240 --slot <agent id> --json` The newest session of the slot holds `counts.tokensIn`, `counts.tokensOut` and `counts.cost`.

</actions>
