# encode

Makes an encoder from a `codec` or a Zod schema: it turns a typed value back into its input form.

```dts
export declare function encode<S extends StandardSchema>(schema: S): Encoder<InferInput<S>, InferOutput<S>>;
```

## Examples

No examples yet.
