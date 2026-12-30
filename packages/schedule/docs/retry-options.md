# RetryOptions

The options of `retry`: how often it runs the op again, how long it waits and which results count.

```dts
export type RetryOptions<A, E> = RetryBase<A, E> & {
    readonly onAttempt?: (event: AttemptEvent<A, E>) => void;
} & ({
    readonly times: number;
    readonly policy?: Policy<E, A>;
} | {
    readonly times?: number;
    readonly policy: Policy<E, A>;
});
```

## Examples

A hook records the kind of each event of a run that succeeds at once:

```ts
import { deepStrictEqual } from 'node:assert';
import { op, run } from '@better-effect/core';
import { retry } from '@better-effect/schedule';
import type { RetryOptions } from '@better-effect/schedule';

const kinds: string[] = [];
const options: RetryOptions<string, never> = {
  times: 0,
  onAttempt: (event) => {
    kinds.push(event.kind);
  },
};

const ping = op('ping')(async () => 'pong');
await run(retry(ping, options));

deepStrictEqual(kinds, ['start', 'ok']);
```
