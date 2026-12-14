# StandardJSONSchema

No summary yet.

```dts
export interface StandardJSONSchema<In = unknown, Out = In> {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        readonly types?: {
            readonly input: In;
            readonly output: Out;
        } | undefined;
        readonly jsonSchema: {
            readonly input: (options: StandardJSONSchemaOptions) => Record<string, unknown>;
            readonly output: (options: StandardJSONSchemaOptions) => Record<string, unknown>;
        };
    };
}
```

## Examples

No examples yet.
