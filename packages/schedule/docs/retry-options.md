# RetryOptions

The options of `retry`: how often it runs the op again, how long it waits and which results count.

```dts
export type RetryOptions<A, E> = RetryBase<A, E> & {
    readonly onAttempt?: (event: AttemptEvent<A, E> & PolicyInfo<E, A>) => void;
} & ({
    readonly times: number;
    readonly policy?: Policy<E, A>;
} | {
    readonly times?: number;
    readonly policy: Policy<E, A>;
});
```

## Examples

No examples yet.
