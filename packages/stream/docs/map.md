# map

Gives the awaited result of `project` for each element, one element at a time.

```dts
export declare function map<T, B>(project: (value: T, index: number, context: {
    readonly signal: AbortSignal;
}) => B | PromiseLike<B>): Operator<T, B>;
```

## Examples

The callback gets the element, its index and a signal. It can return a value or a promise. The signal aborts when the consumer stops while the callback runs.

```ts
import { strict as assert } from 'node:assert';
import { map } from '@better-effect/stream';

const label = map(async (id: number, index, { signal }) => {
  assert.equal(signal.aborted, false);
  return `${index}: order ${id}`;
});

const labels: string[] = [];
for await (const line of label([41, 42])) labels.push(line);

assert.deepEqual(labels, ['0: order 41', '1: order 42']);
```
