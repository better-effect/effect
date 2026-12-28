# Runner: the gauges and the live spans

Two things show what the director does while it runs. The gauges and the times go into the event log. The live spans go to the OpenTelemetry collector of this machine. The gauges work with the live spans off.

## The gauges in the event log

- `gauges`: one event every `gauges.everySeconds` (15). 0 turns off the gauges, `loop-blocked` and `call-times`. A timer of its own writes it, so a slow tick does not delay it. The fields:
  - `slots`: `total`, `busy`, `free` and `held`.
  - `lanes`: for each group of the heavy queue `width`, `running`, `waiting` and `oldestMs`. The width of the short group is the last one that the queue used.
  - `gh`: `total` GitHub calls since the start, `inFlight` GitHub and git calls that run now, and the budget that is left (`remaining`, `graphqlRemaining`).
  - `tick`: its number, the length of the last one, and the time since it began.
  - `loop`: the delay of the event loop in milliseconds (`p50`, `p99`, `max`) and the share of the time that it worked (`use`).
  - `children`: the child processes that run now.
- `loop-blocked`: the event loop worked for 250 ms or more with no pause. It has the length `ms` and the start `from`. There is at most one such event each second, and `more` counts the ones between. A timer looks every 100 ms. The delay is never more than the time that the loop worked, so a machine that slept is no blocked loop.
- `call-times`: the GitHub and git calls that ended since the last gauges, as `[kind, offset, ms]`. The offset counts from `from`. A kind is a word of a closed form, for example `git.fetch` or `gh.issues.comments.list`. An argument, an address or an answer never gets into it. At most 1000 calls are kept between two gauges, and `dropped` counts the rest.
- The code is `ze-factory/domain/director/src/gauges.ts`, `ze-factory/adapters/host-node/src/loop-lag.ts` and `ze-factory/adapters/host-node/src/call-times.ts`.

## The start of each step

- `op-times` has `from` and `spans`: `[step, offset, ms]` for each step, at most 200. An `order:` step is inside the step `order`. It is in `spans` only, so the sums in `steps` count no time twice.
- `tick-times`: a tick that took 1 second or more, with its steps.
- `claim-times`: a claim walk that took 1 second or more, or that claimed. Its steps are `claim:notes`, `claim:pending`, `claim:slots`, `claim:board`, `claim:stages`, `claim:serve` and `claim:rebuild`.
- `start-timing` has `from`, the true start of the step. The steps `walk-started`, `slots-probed` and `board-read` split the time to the first claim.
- An older log has none of these fields. The report then places the steps as before and marks them `approx`.

## The live spans

- The key `otel.enabled` turns them on (the code default is false, and the repository file sets true). `pnpm contribute --otel` turns them on for one start. The supervisor passes its arguments to each runner, so a restart keeps the flag. There is no flag that turns them off: set the key to false.
- The keys `otel` and `gauges` are read at a start only. The runner puts its hook in once, around the whole director, so a change of these keys restarts the runner (`START_KEYS` in `ze-factory/domain/director/src/reload-kinds.ts`).
- With the key off the runner has no hook, and it does not load the OpenTelemetry code.
- `otel.endpoint` must be plain http to `127.0.0.1` or `[::1]`. Any other address is a config error. The runner also refuses it before it opens the exporter.
- The hook makes a span for each op that took `otel.minSpanMs` (20) or more, or that failed. A shorter op is only counted. An op that only waits (`loop-nap`, `heavy-step`) or never ends (`loop-ticks`) gives no span.
- Each minute the event `op-counts` has the 30 names with the most ops, as `[name, count, ms]`. The event `otel-spans` has the spans since the start: `made`, `sent`, `failed`, `dropped` and `queued`.
- A span never waits in an op. It goes into a queue of at most 4096 spans, and the exporter sends at most 512 of them every 5 seconds. A span over the queue or over `otel.maxSpansPerSecond` (500) is dropped and counted.
- A collector that is down changes no run. An export ends after 2 seconds and its spans count as `failed`. The last send at the end of the runner has a limit of 2 seconds.
- When the exporter does not load, the event is `otel-failed`. The runner works on, and it still counts the ops.
- `otel.sample` is the share of the traces that are kept, from 0 to 1. A trace is kept or left out as a whole.

The traces:

- A run has the trace id that `ze-factory/docs/runner/report.md` names. Each step of its slot is a `slot-task` in that trace. The root `run` is sent when the run ends, so a run that goes on has no root yet.
- `director start` goes from the start of the runner to its first claim, with the claim walk in it. A runner that never claims sends no root of it.
- Each tick is a trace `loop-tick` with the gauges as attributes. Each task that a tick starts is a trace of its own, with a link to the tick. A tick under `otel.minSpanMs` gives no span, so a link can name a span that is not there.
- A GitHub or git call is a span with its kind as its name.

## What a live span holds

- The attributes are the closed list of `ze-factory/contracts/model/src/span-attributes.ts`. A value that does not have the form of its name is left out.
- An error gives `error.type`, the name of the error. Its message is never sent.
- A name of an op that is no plain word becomes `other-op`.

## Child processes and sessions

- A gate and a job of the heavy queue get `TRACEPARENT`, the current span. No program of ours reads it today.
- Every other child gets none. This includes the commands of the session host, so a session never gets the trace of the director. `TRACEPARENT` and `TRACESTATE` that the runner itself got are removed from every child.
- The variable is set when the process starts. It is not in the digest of a detached job, so a restarted runner adopts the job as before.

## The live spans and the report

- `pnpm contribute --report --otlp` leaves out each trace that began while the director sent its spans live (from `otel-started` to the next start), so the viewer does not hold it twice. The printed line counts them. `--otlp-all` takes them too.
- A run that began before the live spans did is sent whole by the report, so a part of it can be there twice.

Package: `ze-factory/adapters/tracing`. The one place that puts the hook in is `ze-factory/apps/cli/src/contribute-run.ts`. The proofs are TRNM, TRTL, TRBG, TRFR, TRCR, TRSD and TRST in `ze-factory/adapters/tracing/test`, LLAG, CALK, CALT and TPAR in `ze-factory/adapters/host-node/test`, GAUG, PTIM and TRDX in `ze-factory/domain/director/test`, and CFOT and CRUN in `ze-factory/apps/cli/test`.
