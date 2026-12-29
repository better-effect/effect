# BREAKER_DEFAULTS

The options that `breaker` uses when you leave them out: 5 failures, 30 seconds open and 1 trial.

```dts
export declare const BREAKER_DEFAULTS: Readonly<{
    readonly failureThreshold: 5;
    readonly cooldown: 30000;
    readonly halfOpenTrials: 1;
}>;
```

## Examples

No examples yet.
