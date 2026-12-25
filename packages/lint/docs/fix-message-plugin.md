# FixMessagePlugin

The part of a lint plugin that `checkFixMessages` reads.

```dts
export interface FixMessagePlugin {
    readonly rules: Readonly<Record<string, {
        readonly meta?: {
            readonly messages?: Readonly<Record<string, unknown>>;
        };
    }>>;
}
```

## Examples

No examples yet.
