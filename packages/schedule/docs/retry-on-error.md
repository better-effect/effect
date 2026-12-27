# RetryOnError

No summary yet.

```dts
export type RetryOnError<E> = NameOf<E> | readonly NameOf<E>[] | ((error: E) => boolean | PromiseLike<boolean>);
```

## Examples

No examples yet.
