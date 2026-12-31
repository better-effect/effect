# Count and time your ops

Copy the code below into your app. These helpers are a recipe: no package exports them.

- `counted(counter, target)` adds 1 to the counter each time the op ends, with the attribute `outcome`.
- `timed(histogram, target)` records how long the op took, in milliseconds, with the same attribute.
- `measured({ calls, duration }, target)` does both, and runs the op once.

Each helper returns an op with the same value, error and deps types as `target`, and hands back its ending unchanged. The outcome is `ok`, `failure`, `defect` or `aborted`.

```ts
import assert from 'node:assert/strict';
import { DEFAULT_CLOCK, op, run, settle } from '@better-effect/core';
import type { Clock, Op, Result } from '@better-effect/core';

type Outcome = Result<unknown, unknown>['kind'];
type OutcomeAttributes = Readonly<Record<'outcome', Outcome>>;

interface OutcomeCounter {
  readonly add: (value: number, attributes: OutcomeAttributes) => void;
}

interface DurationHistogram {
  readonly record: (value: number, attributes: OutcomeAttributes) => void;
}

interface CallInstruments {
  readonly calls: OutcomeCounter;
  readonly duration: DurationHistogram;
}

function readMonotonic(clock: Clock = DEFAULT_CLOCK): number {
  return clock.monotonic?.() ?? clock.now();
}

function observed<A, E, R>(
  target: Op<A, E, R>,
  record: (outcome: Outcome, elapsed: number) => void,
): Op<A, E, R> {
  return async (deps, ctx) => {
    const started = readMonotonic(ctx?.clock);
    const settled = await settle(target)(deps, ctx);
    if (settled.kind !== 'ok') return settled;
    record(settled.value.kind, readMonotonic(ctx?.clock) - started);
    return settled.value;
  };
}

function counted<A, E, R>(counter: OutcomeCounter, target: Op<A, E, R>): Op<A, E, R> {
  return observed(target, (outcome) => {
    counter.add(1, { outcome });
  });
}

function timed<A, E, R>(histogram: DurationHistogram, target: Op<A, E, R>): Op<A, E, R> {
  return observed(target, (outcome, elapsed) => {
    histogram.record(elapsed, { outcome });
  });
}

function measured<A, E, R>(instruments: CallInstruments, target: Op<A, E, R>): Op<A, E, R> {
  return timed(instruments.duration, counted(instruments.calls, target));
}

const outcomes: Outcome[] = [];
const durations: number[] = [];
const inMemory: CallInstruments = {
  calls: { add: (_value, { outcome }) => void outcomes.push(outcome) },
  duration: { record: (elapsed) => void durations.push(elapsed) },
};

const loadUser = op('loadUser')(async ({ signal, sleep }) => {
  await sleep(50, { signal });
  return { id: 'u1' };
});

const result = await run(measured(inMemory, loadUser));
assert.deepEqual(result, { kind: 'ok', value: { id: 'u1' } });
assert.deepEqual(outcomes, ['ok']);
assert.equal(durations.length, 1);
```

## Use it with OpenTelemetry

The instruments of OpenTelemetry fit the helpers as they are. Make each instrument once, at module level:

- the counter with `meter.createCounter('user.load.calls')`
- the histogram with `meter.createHistogram('user.load.duration', { unit: 'ms' })`

Then pass them to the helper: `measured({ calls, duration }, loadUser)`.

## Limits

- Nothing is recorded until your app registers an OpenTelemetry SDK.
- An aborted op counts as `aborted`, not as `failure`, and its duration is recorded.
- The duration comes from the monotonic clock, so a change of the system time does not change it. A custom clock with no `monotonic` reading uses `now()`.
- An instrument that throws ends the op as a `defect` with the thrown error.
- To read the values in the same process, use a `MetricReader`.
