# jitter

Wraps a policy so that each wait becomes a random part of it (full jitter).

```dts
export declare const jitter: <E, A>(policy: Policy<E, A>, range?: JitterRange) => Policy<E, A>;
```

## Examples

No examples yet.
