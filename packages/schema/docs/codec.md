# codec

No summary yet.

```dts
export declare function codec<S extends StandardSchema>(schema: S, encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>): StandardSchema<InferInput<S>, InferOutput<S>>;
```

## Examples

No examples yet.
