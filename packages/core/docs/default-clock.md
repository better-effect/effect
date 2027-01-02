# DEFAULT_CLOCK

No summary yet.

```dts
export declare const DEFAULT_CLOCK: Clock;
```

## Examples

`DEFAULT_CLOCK` is the clock that an op uses for `ctx.now()` and `ctx.sleep()` when the run context has no `clock`. It reads the time with `Date.now()` and waits with the timers of the host. A test passes its own clock in the `clock` field of the run context, for example the fake clock of `@better-effect/test`.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_CLOCK, op, run } from '@better-effect/core';
import type { Clock } from '@better-effect/core';

const timeOf = op('timeOf')(async (ctx) => ctx.now());

const before = DEFAULT_CLOCK.now();
const seen = await run(timeOf);
assert.equal(seen.kind, 'ok');
assert.ok(seen.kind === 'ok' && seen.value >= before);

const stopped: Clock = { now: () => 0, sleep: async () => undefined };
assert.deepEqual(await run(timeOf, {}, { clock: stopped }), { kind: 'ok', value: 0 });
```
