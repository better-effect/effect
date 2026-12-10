# RetryOnError

No summary yet.

```dts
export type RetryOnError<E> = NameOf<E> | readonly NameOf<E>[] | ((error: E) => boolean | Promise<boolean>);
```

## Examples

No examples yet.
