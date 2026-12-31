# FixMessageFinding

One rule message that has no fix part.

```dts
export interface FixMessageFinding {
    readonly id: typeof FIX_MESSAGE_MISSING;
    readonly rule: string;
    readonly messageID: string;
    readonly message: string;
}
```

## Examples

No examples yet.
