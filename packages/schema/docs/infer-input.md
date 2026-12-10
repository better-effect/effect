# InferInput

No summary yet.

```dts
export type InferInput<S extends StandardSchema | StandardJSONSchema> = NonNullable<S['~standard']['types']>['input'];
```

## Examples

No examples yet.
