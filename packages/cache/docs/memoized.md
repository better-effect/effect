# Memoized

A memoized factory: the same arguments as the factory, and the same op type.

```dts
export interface Memoized<Args extends readonly unknown[], A, E, R, K extends MemoKey = Extract<DefaultKey<Args>, MemoKey>> {
    (...args: Args): Op<A, E, R>;
    readonly invalidate: (...key: KeyArg<K>) => void;
    readonly invalidateIf: (predicate: (key: K, result: Result<A, E>) => boolean) => void;
    readonly invalidateAll: () => void;
    readonly refresh: (...args: Args) => Op<A, E, R>;
    readonly peek: (...key: KeyArg<K>) => Result<A, E> | undefined;
    readonly set: (key: K, value: A) => void;
    readonly has: (...key: KeyArg<K>) => boolean;
    readonly size: number;
}
```

## Examples

```ts
import { op, run } from '@better-effect/core';
import { memo } from '@better-effect/cache';
import { strict as assert } from 'node:assert';

const loadUser = (id: string) =>
  op('loadUser')(async () => await Promise.resolve(`user ${id}`));
const getUser = memo(loadUser);

await run(getUser('1'));
assert.deepEqual(getUser.peek('1'), { kind: 'ok', value: 'user 1' });
getUser.set('1', 'renamed');
assert.deepEqual(getUser.peek('1'), { kind: 'ok', value: 'renamed' });
getUser.invalidate('1');
assert.equal(getUser.peek('1'), undefined);
```
