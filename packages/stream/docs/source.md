# Source

Everything that an operator can read: an async iterable, a sync iterable or a `ReadableStream`.

```dts
export type Source<T> = AsyncIterable<T> | Iterable<T> | ReadableStream<T>;
```

## Examples

One function that takes a `Source` accepts an array, a `Set`, a generator or a `ReadableStream`.

```ts
import { strict as assert } from 'node:assert';
import { map, type Source } from '@better-effect/stream';

async function doubled(source: Source<number>): Promise<number[]> {
  const values: number[] = [];
  for await (const value of map((item: number) => item * 2)(source)) values.push(value);
  return values;
}

assert.deepEqual(await doubled([1, 2]), [2, 4]);
assert.deepEqual(await doubled(new Set([3])), [6]);
```
