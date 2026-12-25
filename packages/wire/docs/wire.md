# wire

Builds the dependencies that a map of factories describes, in the order that they need each other, and keeps them for later runs.

```dts
export declare function wire<const F extends FactoryRecord>(factories: F, options?: WireOptions): WireResult<F>;
```

## Examples

No examples yet.
