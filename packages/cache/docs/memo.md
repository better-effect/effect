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

The first call for a key runs the factory. A later call for that key gets the stored outcome:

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

The options set what `memo` keeps and what its calls share:

- `inFlight: 'share' | 'separate'` sets what a call does while a load for its key runs. The default, `'share'`, waits for that load and gets its outcome. With `'separate'`, the call starts a load of its own. `undefined` means the default, and `memo` throws a `TypeError` for any other value.
- `capacity` is the number of keys that `memo` keeps: a positive whole number or `Infinity`. The default is `DEFAULT_MEMO_CAPACITY`, 1000 keys. Over the capacity, the key that was used least recently goes first.
- `ttl` is how long an outcome stays, in milliseconds from the end of its load. It is a number, or a function that gets the outcome and the key and returns a number. With no `ttl`, an outcome does not expire.

Two calls for one key that run at the same time share one load by default. With `'separate'`, each one loads:

```ts
import { strict as assert } from 'node:assert';
import { memo } from '@better-effect/cache';
import { all, op, run } from '@better-effect/core';

let loads = 0;
const loadPrice = (product: string) =>
  op('loadPrice')(async (ctx) => {
    loads += 1;
    await ctx.sleep(1);
    return `${product}: 5 EUR`;
  });

const shared = memo(loadPrice, { capacity: 100, ttl: 60_000 });
await run(all([shared('tea'), shared('tea')]));
assert.equal(loads, 1);

const separate = memo(loadPrice, { inFlight: 'separate' });
await run(all([separate('tea'), separate('tea')]));
assert.equal(loads, 3);
```
