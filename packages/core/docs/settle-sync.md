# settleSync

No summary yet.

```dts
export declare function settleSync<A>(call: () => A): Ok<A> | {
    readonly kind: 'defect';
    readonly defect: unknown;
};
```

## Examples

No examples yet.
