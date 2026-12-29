# AttemptPosition

The place of one run: its number overall, the index of its step and its number inside that step.

```dts
export interface AttemptPosition {
    readonly attempt: number;
    readonly step: number;
    readonly stepAttempt: number;
}
```

## Examples

For `retry`, `step` stays 0 and `stepAttempt` equals `attempt`:

```ts
import { deepStrictEqual } from 'node:assert';
import { ok, op, run } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import type { AttemptPosition } from '@better-effect/schedule';

const starts: AttemptPosition[] = [];
const ping = op(async () => ok('pong'));

await run(
  retry(ping, {
    times: 1,
    retryIf: () => true,
    onAttempt: (event) => {
      if (event.kind === 'start') starts.push(event.position);
    },
  }),
);

deepStrictEqual(starts, [
  { attempt: 1, step: 0, stepAttempt: 1 },
  { attempt: 2, step: 0, stepAttempt: 2 },
]);
```
