# filter

Keeps the elements for which `predicate` gives a truthy value.

```dts
export declare function filter<T, S extends T>(predicate: (value: T, index: number) => value is S): Operator<T, S>;

export declare function filter<T>(predicate: (value: T, index: number) => unknown): Operator<T, T>;
```

## Examples

The predicate is not awaited: a promise is truthy, so its element stays. For an asynchronous check, use `map` to await the answer and keep it with the element, and then use `filter`.

```ts
import { strict as assert } from 'node:assert';
import { filter, map } from '@better-effect/stream';

async function isPaid(id: number): Promise<boolean> {
  return id % 2 === 0;
}

const checked = map(async (id: number) => ({ id, paid: await isPaid(id) }))([1, 2, 3, 4]);
const paid = filter((order: { id: number; paid: boolean }) => order.paid)(checked);

const ids: number[] = [];
for await (const order of paid) ids.push(order.id);

assert.deepEqual(ids, [2, 4]);
```
