# fromReadableStream

Reads a `ReadableStream` as an async iterable and releases its lock at the end.

```dts
export declare const fromReadableStream: <T>(stream: ReadableStream<T>) => AsyncIterable<T>;
```

## Examples

No examples yet.
