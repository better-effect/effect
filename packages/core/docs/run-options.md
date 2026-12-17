# RunOptions

No summary yet.

```dts
export interface RunOptions {
    readonly signal?: AbortSignal;
    readonly clock?: Clock;
    readonly random?: () => number;
    readonly attempt?: number;
    readonly waitUntil?: (work: Work) => void;
    readonly shutdown?: AbortSignal;
    readonly detachGrace?: number;
    readonly runHook?: RunHook;
}
```

## Examples

No examples yet.
