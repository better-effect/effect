# memo

Caches the outcomes of an op factory under the key that `key` makes from its arguments.

```dts
export declare function memo<Args extends readonly unknown[], A, E, R, K extends MemoKey>(factory: (...args: Args) => Op<A, E, R>, options: BaseMemoOptions<NoInfer<A>, NoInfer<E>, K> & {
    readonly key: (...args: Args) => K;
}): Memoized<Args, A, E, R, K>;

export declare function memo<Args extends readonly [
] | readonly [
    key: MemoKey
], A, E, R>(factory: (...args: Args) => Op<A, E, R>, options?: BaseMemoOptions<NoInfer<A>, NoInfer<E>, DefaultKey<Args>> & {
    readonly key?: undefined;
}): Memoized<Args, A, E, R, DefaultKey<Args>>;
```

## Examples

```ts
import { op, run } from '@better-effect/core';
import { memo } from '@better-effect/cache';
import { strict as assert } from 'node:assert';

let loads = 0;
const loadUser = (id: string) =>
  op('loadUser')(async () => {
    loads += 1;
    return await Promise.resolve(`user ${id}`);
  });
const getUser = memo(loadUser);

await run(getUser('1'));
await run(getUser('1'));
assert.equal(loads, 1);
```
