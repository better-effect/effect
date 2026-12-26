# WireOptions

The options of `wire`: a signal that aborts the build, what happens after a failed build, an eager start, and a reporter for errors no run receives.

```dts
export interface WireOptions {
    readonly signal?: AbortSignal;
    readonly onBuildFailure?: 'retry' | 'keep';
    readonly eager?: boolean;
    readonly onError?: ErrorReporter;
}
```

## Examples

No examples yet.
