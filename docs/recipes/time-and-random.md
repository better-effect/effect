# Time and random

An op reads the time and random numbers through `now()`, `sleep(ms)` and `random()` on its context. An app gets the real clock and `Math.random`. A test passes its own clock and its own random source to `run`, so the test gives the same result each time.

## Points in time

A point in time is a number of epoch milliseconds, just like the result of `Date.now()`. `now()` returns this number, and `fakeClock({ now })` takes it. Keep the number in your data. Make text for a person at the edge of the app, for example with `Intl.DateTimeFormat`.

## Durations

A duration is a number of milliseconds. Write five minutes as `5 * 60_000`. Both `sleep` and `timeout` wait on the clock of the run, so a fake clock controls both. An abort of the run ends the wait of `sleep`. The example passes `signal` to show this in the call, as the lint rule `forward-signal` asks.

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { assertOk, fakeClock } from '@better-effect/test';

const REMINDER_DELAY = 5 * 60_000;

const sendReminder = op('sendReminder')(async ({ now, signal, sleep }) => {
  await sleep(REMINDER_DELAY, { signal });
  return now();
});

const start = Date.UTC(2027, 0, 1);
const clock = fakeClock({ now: start });
const reminder = run(sendReminder, {}, { clock });
await clock.advance(REMINDER_DELAY);

assert.equal(assertOk(await reminder), start + REMINDER_DELAY);
```

## Temporal is optional

better-effect never needs `Temporal`, and some runtimes do not have it. If your runtime has it, convert at the edge of the app. `Temporal.Instant.fromEpochMilliseconds(now())` makes an instant, and `Temporal.Duration.from({ minutes: 5 }).total('milliseconds')` makes a number that `sleep` takes.

## Random numbers

`random()` returns a number from 0 up to, but not including, 1. Use it for a sample, a shuffle or jitter. In a test, pass `fakeRandom({ seed })`. The same seed gives the same numbers in each run with the same version of `@better-effect/test`. The numbers can change between releases, so do not snapshot them. An op body that waits for nothing returns its value with `Promise.resolve`.

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { assertOk, fakeRandom } from '@better-effect/test';

const drawThree = op('drawThree')(async ({ random }) =>
  Promise.resolve([random(), random(), random()]),
);

const first = assertOk(await run(drawThree, {}, { random: fakeRandom({ seed: 'draw' }) }));
const second = assertOk(await run(drawThree, {}, { random: fakeRandom({ seed: 'draw' }) }));

assert.deepEqual(second, first);
```

## Not for secrets

`random()` and `fakeRandom` are predictable. Do not use them for a token, a password, a key or an ID that must be hard to guess. Declare an `ids` dep of the type `IdSource`, and wire `cryptoIds` in the app. It uses the platform `crypto`. In code outside an op, call `crypto.getRandomValues` or `crypto.randomUUID`.

```ts
import { strict as assert } from 'node:assert';
import { cryptoIds, op, run } from '@better-effect/core';
import type { IdSource } from '@better-effect/core';
import { assertOk } from '@better-effect/test';

const makeToken = op<{ deps: { ids: IdSource } }>('makeToken')(async ({ deps }) =>
  Promise.resolve(deps.ids.randomBytes(32)),
);

const token = assertOk(await run(makeToken, { ids: cryptoIds }));

assert.equal(token.length, 32);
```

In a test, pass `fakeIds({ seed: 1 })` as the `ids` dep.
