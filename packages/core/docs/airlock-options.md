# AirlockOptions

No summary yet.

```dts
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
    readonly retryOnError?: RetryChoice<NoInfer<E>>;
    readonly times?: number;
} & AirlockSpacing<NoInfer<E>>;
```

## Examples

No examples yet.
