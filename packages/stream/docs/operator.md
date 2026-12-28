# Operator

A function from a source to an async iterable.

```dts
export type Operator<T, B> = (source: Source<T>) => AsyncIterable<B>;
```

## Examples

An operator is applied by a call. There is no `pipe`.

```ts
import { strict as assert } from 'node:assert';
import { filter, map, type Operator } from '@better-effect/stream';

const positive: Operator<number, number> = filter((value: number) => value > 0);
const asText: Operator<number, string> = map((value: number) => value.toFixed(2));

const prices: string[] = [];
for await (const price of asText(positive([-1, 5, 7.5]))) prices.push(price);

assert.deepEqual(prices, ['5.00', '7.50']);
```
