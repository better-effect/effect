# CircuitOpen

The failure of a call that an open `breaker` rejects: `retryAfter` is the time to wait in milliseconds.

```dts
export declare class CircuitOpen extends CircuitOpen_base<{
    readonly retryAfter: number;
    readonly key?: string;
    readonly message?: string;
}> {
}
```

## Examples

No examples yet.
