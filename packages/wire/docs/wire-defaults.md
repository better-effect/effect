# WIRE_DEFAULTS

The default options of `wire`: the build starts at the first run, and a failed build is tried again at the next run.

```dts
export declare const WIRE_DEFAULTS: {
    readonly eager: false;
    readonly onBuildFailure: 'retry';
};
```

## Examples

No examples yet.
