# wire

Builds a record of dependencies from factories that can read each other, and shares one build between callers.

```dts
export declare function wire<const F extends FactoryRecord>(factories: F, options?: WireOptions): WireResult<F>;
```

## Examples

No examples yet.
