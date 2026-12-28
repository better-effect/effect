# toReadableStream

Gives a `ReadableStream` that pulls one element of the source for each read.

```dts
export declare function toReadableStream<T>(source: Source<T>): ReadableStream<T>;
```

## Examples

The result can be the body of a `Response`. A cancel of the stream stops the source.

```ts
import { strict as assert } from 'node:assert';
import { map, toReadableStream } from '@better-effect/stream';

const lines = map((id: number) => `order ${id}\n`)([1, 2]);
const response = new Response(toReadableStream(lines).pipeThrough(new TextEncoderStream()));

assert.equal(await response.text(), 'order 1\norder 2\n');
```
