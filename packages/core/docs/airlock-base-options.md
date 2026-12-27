# AirlockBaseOptions

The options that every `airlock` needs: how it turns a thrown value into a failure.

```dts
export interface AirlockBaseOptions<E> {
    readonly classify: (thrown: unknown) => E;
}
```

## Examples

No examples yet.
