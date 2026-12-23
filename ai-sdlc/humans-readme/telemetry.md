# Telemetry of the agent harnesses

Each machine that runs agent slots has one local OpenTelemetry Collector. Claude Code, Codex and Grok send their events to it. OpenCode is not usable yet: the runner leaves it out. The runner writes the facts of each run into its run folder, and the worker report reads them as the source `director`. The watch reads these events to see what happens inside a run.

## What is collected

- Claude Code: log events (prompts, API requests and errors, tool decisions and results, tokens, cost) and metrics.
- Codex: log events (prompts, tool decisions, API requests, tokens).
- OpenCode: traces, logs and metrics of its experimental OpenTelemetry support.
- Grok: logs and metrics of its external OTLP export. Grok redacts content by default.

Prompt text is in the events. This is necessary to find the slot of a session from the first line of its prompt.

The setup turns on prompt and tool logging in the global config of each harness. So every session of the owner is logged, not only the sessions of the runner. To turn it off, run `pnpm setup-otel --uninstall`.

## The price of a run

Each trace holds the cost of its run at the API list price. It compares runs and models. It is not the spend of a subscription.

The price table is `ze-factory/support/pricing/prices.json`. The runner and the worker report read the same table.

A start refuses a slot whose model has no row. The line names the model and the file. `--allow-unpriced` starts it anyway, and its traces hold `cost=unpriced`.

A model that a run uses besides its slot model, and that has no row, does not make the run unpriced. The cost is the sum of the priced part. The line `unpriced: <model>:<tokens>` in the trace names the rest.

To add a model: open the official price page of its vendor. Add a row under `models` with `input`, `cachedInput` and `output` in USD per million tokens. Add `cacheWrite` (the 5-minute cache write rate) when the page names one. Add `longContext` when the page names a long-context tier. Put the address of the page in `source`. Set `checked` to the date you read the pages.

OpenCode reports no tokens. Its traces hold `tokens=unknown usage=harness-reports-none`. Its token mapping is not verified against a recorded row.

## Where it stays

- The collector listens on `127.0.0.1:4317` (gRPC) and `127.0.0.1:4318` (HTTP) only.
- It writes JSON lines to `~/.better-effect/otel/logs.jsonl`, `metrics.jsonl` and `traces.jsonl`.
- It rotates each file at 100 MB and keeps files for 7 days. Traces keep up to 3 GB (30 files of 100 MB); logs and metrics keep up to 2 GB and 1 GB. A collector that was set up with an older config keeps 200 trace files (20 GB) until you run `pnpm setup-otel` once more.
- The collector drops each span shorter than 100 ms, unless its status is an error. `BE_OTEL_MIN_SPAN_NANOS` changes that limit when you run the setup.
- Nothing leaves the machine. No cloud account is used.

## Install

```sh
pnpm setup-otel
```

The setup does these steps:

1. It downloads one pinned `otelcol-contrib` and checks its checksum.
2. It writes the collector config and a user service (launchd on macOS, systemd on Linux), and starts it.
3. It merges the settings of each installed harness. It backs up each file before the first change.
4. It sends one test event and reads it back from `logs.jsonl`.

Then stop the runner and start it again. New sessions send events. A running session does not.

The runner does this step for you. At each start, it runs the check below. A line `FAIL` of the collector, or of a harness that the runner can use, makes the runner run the setup and then the check again, before it starts a session. The line `OK telemetry: enabled now (...)` names what was wrong. A `FAIL` of a harness that the runner cannot use, and a `FAIL` of the old session app, are not a reason to run the setup. When the second check still fails, the runner stops and tells you to follow this file. With `--dry-run` the runner changes nothing and says what it would enable. The setup and the check are the keys `telemetrySetup` and `telemetryCheck` of the config file of the runner.

A second run changes nothing when all is in place.

## Settings that the setup changes

| Harness     | File                                | What                                                                               |
| ----------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| Claude Code | `~/.claude/settings.json`           | `env`: `CLAUDE_CODE_ENABLE_TELEMETRY`, `OTEL_*` to `127.0.0.1:4317`                |
| Codex       | `~/.codex/config.toml`              | one `[otel]` table to `127.0.0.1:4318/v1/logs`                                     |
| OpenCode    | `~/.config/opencode/opencode.jsonc` | `experimental.openTelemetry: true`                                                 |
| Grok        | `~/.grok/config.toml`               | a marked block with the keys `telemetry.otel_*`, endpoint `127.0.0.1:4318`         |
| (optional)  | `~/.t3/userdata/settings.json`      | written only when the file exists, for a person who still uses the old session app |

Backups are in `~/.better-effect/otel/backups/`. The file `<name>.orig` is the file before the first install.

## Check

```sh
pnpm setup-otel --check
```

Each line starts with `OK`, `FAIL` or `SKIP`. The exit code is 0 when no line failed.

## Read one event

```sh
tail -n 1 ~/.better-effect/otel/logs.jsonl | node -e 'process.stdin.on("data", (d) => console.dir(JSON.parse(d), { depth: 8 }))'
```

Each line is one OTLP export: `resourceLogs[].scopeLogs[].logRecords[]`. The attribute `service.name` names the harness. Claude Code puts the session in `session.id`. Codex puts it in `conversation.id`.

## Turn it off

- To stop the collector for a time on macOS: `launchctl bootout gui/$(id -u)/dev.better-effect.otelcol`. To start it again, run the setup.
- The harnesses keep their settings. When the collector is off, their export fails without effect on the run.

## Remove

```sh
pnpm setup-otel --uninstall
```

This removes the service, the binary, the collector config and each setting that the setup added. It removes the settings key by key, so your later edits to those files stay. The event files and the backups stay in `~/.better-effect/otel/`. Delete that folder to remove them.
