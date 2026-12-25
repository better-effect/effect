# DEFAULT_RETRY_AFTER

Reads the wait in milliseconds from the `retryAfter` field of a failure, or gives `undefined` when there is no usable one.

```dts
export declare const DEFAULT_RETRY_AFTER: (failure: unknown) => number | undefined;
```

## Examples

No examples yet.
