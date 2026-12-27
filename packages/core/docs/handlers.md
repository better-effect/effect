# Handlers

No summary yet.

```dts
export type Handlers<E> = {
    readonly [T in NameOf<E>]?: (error: Extract<E, {
        readonly name: T;
    }>) => unknown;
};
```

## Examples

No examples yet.
