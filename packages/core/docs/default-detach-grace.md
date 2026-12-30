# DEFAULT_DETACH_GRACE

The milliseconds that detached work may still run after its run is aborted, when the run context gives no `detachGraceMs`.

```dts
export declare const DEFAULT_DETACH_GRACE = 30000;
```

## Examples

`DEFAULT_DETACH_GRACE` is the time in milliseconds that work started with `ctx.waitUntil` may go on after the run is stopped, when the run context has no `detachGraceMs`: `30000`. After that time the signal of the detached work aborts. The `detachGraceMs` field of the run context sets another time; `Infinity` waits for the work to end.

The sample passes a clock that records each wait, so it does not wait 30 seconds.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_CLOCK, DEFAULT_DETACH_GRACE, op, run } from '@better-effect/core';
import type { Clock } from '@better-effect/core';

async function graceOf(detachGraceMs?: number): Promise<readonly number[]> {
  const waits: number[] = [];
  const clock: Clock = {
    now: () => DEFAULT_CLOCK.now(),
    sleep: async (ms, options) => {
      waits.push(ms);
      return DEFAULT_CLOCK.sleep(0, options);
    },
  };
  const shutdown = new AbortController();
  const background = op('background')(
    async (ctx) =>
      new Promise<void>((resolve) => {
        ctx.signal.addEventListener('abort', () => resolve(), { once: true });
      }),
  );
  const main = op('main')(async (ctx) => {
    ctx.waitUntil(background);
    shutdown.abort();
    return 'done';
  });
  const grace = detachGraceMs === undefined ? {} : { detachGraceMs };
  await run(main, {}, { clock, shutdown: shutdown.signal, ...grace });
  return waits;
}

assert.equal(DEFAULT_DETACH_GRACE, 30_000);
assert.deepEqual(await graceOf(), [DEFAULT_DETACH_GRACE]);
assert.deepEqual(await graceOf(50), [50]);
```
