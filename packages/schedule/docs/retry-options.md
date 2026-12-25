# RetryOptions

The options of `retry`: which results it retries, how many times, and how long it waits between runs.

```dts
export type RetryOptions<A, E> = RetryBase<A, E> & ({
    readonly times: number;
    readonly policy?: Policy<E, A>;
} | {
    readonly times?: number;
    readonly policy: Policy<E, A>;
});
```

## Examples

No examples yet.
