# InferOutput

The type of the value that a schema gives after a successful check.

```dts
export type InferOutput<S extends StandardSchema | StandardJSONSchema> = NonNullable<S['~standard']['types']>['output'];
```

## Examples

No examples yet.
