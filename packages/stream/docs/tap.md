# tap

Awaits `effect` for each element and passes the element on unchanged.

```dts
export declare function tap<T>(effect: (value: T, index: number, context: {
    readonly signal: AbortSignal;
}) => unknown): Operator<T, T>;
```

## Examples

`tap` does not read ahead: it runs `effect` only for the elements that the consumer asks for.

```ts
import { strict as assert } from 'node:assert';
import { tap } from '@better-effect/stream';

const seen: string[] = [];
const audit = tap(async (name: string) => {
  seen.push(name);
});

for await (const name of audit(['Ada', 'Grace', 'Alan'])) {
  if (name === 'Grace') break;
}

assert.deepEqual(seen, ['Ada', 'Grace']);
```
