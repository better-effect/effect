# RetryOptions

No summary yet.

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
