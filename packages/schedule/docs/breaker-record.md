# BreakerRecord

The plain JSON state of one `breaker`, as a store holds it.

```dts
export interface BreakerRecord {
    readonly state: 'closed' | 'open' | 'half-open';
    readonly period: number;
    readonly failures: number;
    readonly openedAt: number;
    readonly successes: number;
    readonly trials: readonly number[];
}
```

## Examples

No examples yet.
