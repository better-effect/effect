# FixMessagePlugin

No summary yet.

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
