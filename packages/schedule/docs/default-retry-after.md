# DEFAULT_RETRY_AFTER

Reads the wait in milliseconds from the failure's own `retryAfter` field; gives `undefined` unless it is a finite number of 0 or more.

```dts
export declare const DEFAULT_RETRY_AFTER: (failure: unknown) => number | undefined;
```

## Examples

No examples yet.
