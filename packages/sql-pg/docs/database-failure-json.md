# DatabaseFailureJSON

A database failure as it is serialised: no cause, no stack.

```dts
export interface DatabaseFailureJSON<Tag extends string> {
    readonly [field: string]: unknown;
    readonly name: Tag;
    readonly message: string;
    readonly code?: string;
    readonly constraint?: string;
}
```

## Examples

No examples yet.
