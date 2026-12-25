# StandardSchemaLike

The structural Standard Schema v1 validator that checks what a store gives back.

```dts
export interface StandardSchemaLike<Out> {
    readonly '~standard': {
        readonly version: 1;
        readonly vendor: string;
        readonly validate: (value: unknown) => {
            readonly value: Out;
            readonly issues?: undefined;
        } | {
            readonly issues: readonly unknown[];
        } | Promise<{
            readonly value: Out;
            readonly issues?: undefined;
        } | {
            readonly issues: readonly unknown[];
        }>;
        readonly types?: {
            readonly input: unknown;
            readonly output: Out;
        } | undefined;
    };
}
```

## Examples

No examples yet.
