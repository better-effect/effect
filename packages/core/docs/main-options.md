# MainOptions

The options of `runMain`, which it reads once at the call.

```dts
export interface MainOptions<A, E, R> {
    readonly deps?: R;
    readonly exitCode?: (failure: E) => number;
    readonly report?: false | ((result: Result<A, E>) => void);
    readonly onShutdown?: () => void | PromiseLike<void>;
    readonly exitTimeout?: number;
    readonly signals?: readonly MainSignal[];
}
```

## Examples

No examples yet.
