# AirlockOptions

No summary yet.

```dts
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
    readonly retryOnError?: RetryOnError<NoInfer<E>> | false;
    readonly times?: number;
} & RetryDelay<NoInfer<E>>;
```

## Examples

No examples yet.
