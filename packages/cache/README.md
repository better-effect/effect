# @better-effect/cache

Memoisation and batching for @better-effect/core ops.

- `memo(factory, options)` caches the outcomes of an op factory by key. By default, calls for the same key share one load.
- `batch(loader, options)` collects single-key calls into one call of a loader that takes many keys.

## Example

```ts
import { all, ok, run } from '@better-effect/core';
import { batch, memo } from '@better-effect/cache';

const getName = memo(
  batch(async (ids: readonly number[]) => ids.map((id) => ok(`user ${String(id)}`))),
);
const result = await run(all([getName(1), getName(2), getName(1)]));
```

The loader runs once, with the keys 1 and 2, and returns one `Result` for each key in key order. A later call for one of these keys gets the cached outcome.

## Entry points

| Import path            | Contents                                                                |
| ---------------------- | ----------------------------------------------------------------------- |
| `@better-effect/cache` | `memo`, `DEFAULT_MEMO_CAPACITY`, `DEFAULT_MEMO_IN_FLIGHT` and its types |
| `@better-effect/cache` | `batch`, `DEFAULT_MAX_BATCH`, `DEFAULT_BATCH_WINDOW` and its types      |
| `@better-effect/cache` | `KeyValueStore`, the type of a store for `persist`                      |

The package ships a reference page for each export in `docs`.
