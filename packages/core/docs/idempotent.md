# idempotent

## `idempotent`

Wraps an op and marks it as safe to run more than once.

```dts
export declare function idempotent<A, E, R>(op: Op<A, E, R>): Op<A, E, R> & Idempotent;
```

## `Idempotent`

The mark of an op that is safe to run more than once.

```dts
export interface Idempotent {
    readonly idempotent: true;
}
```

## Examples

No examples yet.
