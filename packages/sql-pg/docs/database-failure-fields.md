# DatabaseFailureFields

What every database failure carries: the driver error, its message and the deciding code.

```dts
export interface DatabaseFailureFields {
    readonly cause: unknown;
    readonly message?: string;
    readonly code?: string;
}
```

## Examples

No examples yet.
