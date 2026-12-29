# AttemptEvent

What `onAttempt` receives: one `start` before each run and one end event after it.

```dts
export type AttemptEvent<A, E> = {
    readonly kind: 'start';
    readonly position: AttemptPosition;
} | {
    readonly kind: 'ok';
    readonly position: AttemptPosition;
    readonly value: A;
    readonly duration: number;
    readonly delay: number | undefined;
} | {
    readonly kind: 'failure';
    readonly position: AttemptPosition;
    readonly error: E;
    readonly duration: number;
    readonly delay: number | undefined;
} | {
    readonly kind: 'defect';
    readonly position: AttemptPosition;
    readonly defect: unknown;
    readonly duration: number;
} | {
    readonly kind: 'aborted';
    readonly position: AttemptPosition;
    readonly reason: unknown;
    readonly duration: number;
};
```

## Examples

Narrow by `kind` before you read the payload:

```ts
import { strictEqual } from 'node:assert';
import type { AttemptEvent } from '@better-effect/schedule';

function valueOf(event: AttemptEvent<string, never>): string | undefined {
  return event.kind === 'ok' ? event.value : undefined;
}

const position = { attempt: 1, step: 0, stepAttempt: 1 };

strictEqual(valueOf({ kind: 'start', position }), undefined);
strictEqual(
  valueOf({ kind: 'ok', position, value: 'done', duration: 0, delay: undefined }),
  'done',
);
```
