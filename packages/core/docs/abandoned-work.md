# AbandonedWork

The defect of a scope whose children still run when `abandonAfter` has passed.

```dts
export declare class AbandonedWork extends Error {
    readonly name: "AbandonedWork";
    readonly names: readonly string[];
    readonly ms: number;
    constructor(fields: {
        readonly names: readonly string[];
        readonly ms: number;
    });
}
```

## Examples

No examples yet.
