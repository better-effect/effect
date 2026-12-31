# LeftOutRule

One rule that a preset leaves out because of a compiler flag, with the reason as a text line.

```dts
export interface LeftOutRule {
    readonly rule: string;
    readonly flag: CompilerFlag;
    readonly line: string;
}
```

## Examples

No examples yet.
