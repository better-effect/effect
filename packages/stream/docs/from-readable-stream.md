# fromReadableStream

Reads a `ReadableStream` as an async iterable and releases its lock at the end.

```dts
export declare function fromReadableStream<T>(stream: ReadableStream<T>): AsyncIterable<T>;
```

## Examples

The stream is read through its reader, so it needs no async iterator. A consumer that stops early cancels the stream.

```ts
import { strict as assert } from 'node:assert';
import { fromReadableStream } from '@better-effect/stream';

let cancelled = false;
const body = new ReadableStream<string>({
  start(controller) {
    controller.enqueue('first');
    controller.enqueue('second');
  },
  cancel() {
    cancelled = true;
  },
});

for await (const chunk of fromReadableStream(body)) {
  assert.equal(chunk, 'first');
  break;
}

assert.equal(cancelled, true);
assert.equal(body.locked, false);
```
