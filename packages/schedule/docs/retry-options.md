# RetryOptions

The options of `retry`: how many extra tries, how long to wait and what to retry.

```dts
export type RetryOptions<A, E> = Spacing<E, A> & {
    readonly times?: number;
    readonly retryAfter?: false | ((error: E) => number | undefined);
    readonly retryOnError?: RetryOnError<E>;
    readonly retryIf?: (value: A) => boolean | PromiseLike<boolean>;
    readonly onAttempt?: (info: PolicyInfo<E, A>) => void;
};
```

## Examples

No examples yet.
