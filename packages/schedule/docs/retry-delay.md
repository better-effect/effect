# RetryDelay

No summary yet.

```dts
export type RetryDelay<E> = {
    readonly delay?: number;
    readonly policy?: never;
} | {
    readonly delay?: never;
    readonly policy?: Policy<E>;
};
```

## Examples

No examples yet.
