# BorrowedRule

A rule of ESLint, typescript-eslint or eslint-plugin-unicorn that a config switches on.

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
