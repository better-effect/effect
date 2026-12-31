# codec

Pairs a schema with a function that turns its output back into its input, so that `encode` can use the schema.

```dts
export declare function codec<S extends StandardSchema>(schema: S, encodeWith: (value: InferOutput<S>) => InferInput<S> | Promise<InferInput<S>>): StandardSchema<InferInput<S>, InferOutput<S>>;
```

## Examples

No examples yet.
