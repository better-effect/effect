---
'@better-effect/cli': minor
---

The cli has no time port of its own any more. `Clock`, `nodeClock`, `Io.clock` and `Ports.clock` are removed. `upgrade(options, ports, context?)` and the bench driver `runInvocations(invoke, event, plan, context?)` read the clock of the run context, and read the host clock when no context is given. The bench result fields are renamed: `latenciesMs` is `latencies`, `elapsedMs` is `elapsed`, `latencyMs` is `latency`, `durationMs` is `duration`, `checkTimeMs` is `checkTime`, `totalTimeMs` is `totalTime`, `coldStartMs` is `coldStart`, and `UPSTREAM_LATENCY_MS` is `UPSTREAM_LATENCY`. The values are still plain milliseconds.
