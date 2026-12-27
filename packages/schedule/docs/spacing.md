# Spacing

The wait between tries, given as a fixed `delay` or as a `policy`, never both.

```dts
export type Spacing<E, A> = {
    readonly delay?: number;
    readonly policy?: never;
} | {
    readonly delay?: never;
    readonly policy?: Policy<E, A>;
};
```

## Examples

No examples yet.
