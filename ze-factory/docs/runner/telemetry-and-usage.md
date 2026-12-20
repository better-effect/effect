# Runner: telemetry, trace note and usage

Package: `ze-factory/adapters/telemetry`. It does the trace note, the usage of a run and the telemetry self-check.

## The trace note: one note for each run

- Before the runner posts a trace note, it looks for a `trace` marker with the run id on the item. When it exists, the runner posts none.
