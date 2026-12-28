# @better-effect/stream

Async iterables and Web Streams with curried operators, backpressure and cancellation.

Status: in progress. `map`, `filter`, `tap` and the `ReadableStream` edges are available.

## Entry points

| Import path             | Contents                                                                               |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `@better-effect/stream` | `map`, `filter`, `tap`, `fromReadableStream`, `toReadableStream`, `Source`, `Operator` |

## Exports

| Export               | What it is                                                     |
| -------------------- | -------------------------------------------------------------- |
| `map`                | Gives the awaited result of a callback for each element.       |
| `filter`             | Keeps the elements for which a predicate gives a truthy value. |
| `tap`                | Awaits a callback for each element and passes the element on.  |
| `fromReadableStream` | Reads a `ReadableStream` as an async iterable.                 |
| `toReadableStream`   | Gives a `ReadableStream` over a source.                        |
| `Source`             | An async iterable, a sync iterable or a `ReadableStream`.      |
| `Operator`           | A function from a source to an async iterable.                 |

## Example

```ts
import { filter, map, toReadableStream } from '@better-effect/stream';

const wanted = filter((row: Row) => row.active)(response.body);
const enriched = map(async (row: Row, _index, { signal }) => lookup(row.id, { signal }))(wanted);
return new Response(toReadableStream(enriched));
```

Rows come in source order, and one request runs at a time. A disconnect aborts the open request, waits for it, and then cancels `response.body` and releases its lock.

## Rules

- Nothing is read before the first `next()`. Each iteration opens the source again.
- One element is read at a time, and one callback runs at a time.
- An operator is applied by a call: `map(project)(source)`. There is no `pipe`.
- A stop aborts the signal of the running callback at once. It is done only when that callback and the cleanup of the source are done. A source that waits without a signal delays the stop until its read settles.
- A callback that awaits the `return()` of its own iteration never ends, because the stop waits for the callback.
- A failure of a callback or of the source passes unchanged.
- A failed close of the source is not dropped. After a callback failure, `next()` rejects with a `SuppressedError` whose `error` is the failure of the close and whose `suppressed` is the failure of the callback.
- The predicate of `filter` is not awaited. For an asynchronous check, use `map` and then `filter`.
