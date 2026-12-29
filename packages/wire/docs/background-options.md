# BackgroundOptions

The options for detached work of a wiring: how long disposal waits for it, in milliseconds.

```dts
export interface BackgroundOptions {
    readonly deadline?: number;
}
```

## Examples

`deadline` is a number of milliseconds, 0 or more, and `Infinity` waits for all work. Without it, disposal waits `WIRE_DEFAULTS.backgroundDeadline` (30 000 ms). On Kubernetes, keep it below the `terminationGracePeriodSeconds` of the pod, or the pod is killed before the disposal ends.

When the deadline passes, the `shutdown` signal of the wiring aborts. A task that watches its signal then ends:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';

const app = wire({ greeting: () => 'hello' }, { background: { deadline: 10 } });
let aborted = false;
const task = op('task')(async ({ signal }) => {
  await new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
  aborted = true;
});
const handler = op('handler')(async (ctx) => {
  ctx.waitUntil(task);
});

await run(handler, {}, { waitUntil: app.waitUntil, shutdown: app.shutdown });
await app[Symbol.asyncDispose]();

assert.equal(aborted, true);
```
