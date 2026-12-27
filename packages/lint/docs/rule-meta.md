# RuleMeta

The facts about one rule: its tier, severity, needs and fix.

```dts
export interface RuleMeta {
    readonly id: RuleName;
    readonly tier: 1 | 2;
    readonly severity: Exclude<Severity, 'off'>;
    readonly needs: RuleNeeds;
    readonly fix: RuleFix;
    readonly cites: readonly string[];
    readonly fixMessage: string;
    readonly only?: 'migrate-from-effect';
}
```

## Examples

No examples yet.
