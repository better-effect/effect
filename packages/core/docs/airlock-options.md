# AirlockOptions

The options of `airlock`: how it classifies a thrown value, and which failures it retries, how often and how far apart.

```dts
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
    readonly retryOnError?: RetryOnError<NoInfer<E>> | false;
    readonly times?: number;
} & RetryDelay<NoInfer<E>>;
```

## Examples

No examples yet.
