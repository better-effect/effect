# InferInput

The type of the input that a schema accepts.

```dts
export type InferInput<S extends StandardSchema | StandardJSONSchema> = NonNullable<S['~standard']['types']>['input'];
```

## Examples

No examples yet.
