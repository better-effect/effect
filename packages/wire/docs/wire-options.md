# WireOptions

The options of `wire`: a signal that aborts the build, what happens after a failed build and whether the build starts at once.

```dts
export interface WireOptions {
    readonly signal?: AbortSignal;
    readonly onBuildFailure?: 'retry' | 'keep';
    readonly eager?: boolean;
}
```

## Examples

No examples yet.
