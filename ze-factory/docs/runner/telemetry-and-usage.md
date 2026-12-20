# Runner: telemetry, trace note and usage

Package: `ze-factory/domain/director`. It does the trace note, the usage of a run and the telemetry self-check, as steps of the finish of a run. `ze-factory/adapters/telemetry` holds only the usage reader.

## The trace note: one note for each run

- Before the runner posts a trace note, it looks for a `trace` marker with the run id on the item. When it exists, the runner posts none.

## The self-check

- `self-check`: `node --conditions=@better-effect/source <root of the main clone>/ze-factory/apps/worker-report/src/main.ts --self` The runner runs it in the worktree of a run, from its root, before the release. Never in the main clone or in a scratch worktree. A run with no worktree skips it, and the trace note says `self-check: no worktree`. It prints `clean` and ends with 0, or it prints the files that are not committed and the count of commits that are not pushed, and ends with 1.
