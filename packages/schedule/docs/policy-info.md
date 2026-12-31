# PolicyInfo

No summary yet.

```dts
export interface PolicyInfo<E = unknown, A = unknown> {
    readonly attempt: number;
    readonly elapsed: number;
    readonly startedAt: number;
    readonly error?: E;
    readonly value?: A;
    readonly random: () => number;
}
```

## Examples

No examples yet.
