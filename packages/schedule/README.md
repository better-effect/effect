# @better-effect/schedule

Retry and circuit breaker policies for @better-effect/core ops.

`retry(op, options)` runs an op again after a failure. It does not wait between tries unless you give a `delay` or a `policy`, or the failure carries a `retryAfter` hint.

## Backoff

```ts
import { exponential, jitter, retry } from '@better-effect/schedule';

const patient = retry(load, { times: 3, policy: jitter(exponential({ base: 100 })) });
```

`load` is your op. It runs again at most 3 times. The longest waits are 100, 200 and 400 ms, and each real wait is a random part of that.

## Circuit breaker

`breaker(options)(op)` stops calling an op that keeps failing, and rejects with `CircuitOpen` while it is open.

A breaker over a shared store has no compare-and-set: two servers can race, which costs one more trial or one lost count, or drops a newer record at the end of an outage.
A store that fails or takes more than 1000 ms is replaced by memory counters of this server until it takes a write again.
A store that gave no answer in that time is asked again only after 5000 ms, and the calls in between do not wait for it.

## Entry points

| Import path               | Contents                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@better-effect/schedule` | `retry`, `breaker`, `BREAKER_DEFAULTS`, `CircuitOpen`, `exponential`, `jitter`, `maxElapsed`, `DEFAULT_RETRY_AFTER`, `DEFAULT_EXPONENTIAL_FACTOR`, `DEFAULT_EXPONENTIAL_MAX_DELAY` and the types |

- `exponential({ base, factor, maxDelay })` waits `base` ms first and multiplies the wait by `factor` at each attempt, up to `maxDelay`. It never stops by itself, so bound the retry with `times` or `maxElapsed`.
- `jitter(policy)` turns each wait into a random whole number of milliseconds from 0 up to that wait (full jitter).
- `maxElapsed(policy, ms)` stops once the run has lasted longer than `ms`. At exactly `ms` it still allows another try.

All times are in milliseconds. An option that is out of range throws a `RangeError` when you call the builder.

## Defaults

| Constant                        | Value      | Used for                               |
| ------------------------------- | ---------- | -------------------------------------- |
| `DEFAULT_EXPONENTIAL_FACTOR`    | `2`        | `factor` of `exponential`              |
| `DEFAULT_EXPONENTIAL_MAX_DELAY` | `Infinity` | `maxDelay` of `exponential`, so no cap |

## Deprecated

The second argument of `jitter`, a `JitterRange` such as `{ min: 0.8, max: 1.2 }`, is deprecated. It is kept for Effect behaviour in migrated code; remove it when no longer needed.

The package ships a reference page for each export in `docs`.
