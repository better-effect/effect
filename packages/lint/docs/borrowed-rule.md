# BorrowedRule

A rule of ESLint or typescript-eslint that a preset switches on.

```dts
export interface BorrowedRule {
    readonly id: string;
    readonly level: Severity;
    readonly options: readonly unknown[];
    readonly strict?: {
        readonly level: Severity;
        readonly options: readonly unknown[];
    };
    readonly note: string;
}
```

## Examples

No examples yet.
