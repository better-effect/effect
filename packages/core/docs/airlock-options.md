# AirlockOptions

The options of `airlock`: how it classifies a thrown value, which failures it retries, how often and how far apart, and whether it abandons a pending call on abort (default: `false`).

```dts
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
    readonly abandonOnAbort?: boolean;
    readonly retryOnError?: RetryOnError<NoInfer<E>> | false;
    readonly times?: number;
} & RetryDelay<NoInfer<E>>;
```

## Examples

No examples yet.
