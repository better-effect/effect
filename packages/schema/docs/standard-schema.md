# StandardSchema

No summary yet.

```dts
export interface StandardSchema<In = unknown, Out = In> {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        readonly validate: (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;
        readonly types?: {
            readonly input: In;
            readonly output: Out;
        } | undefined;
    };
}
```

## Examples

No examples yet.
