# CatalogueRow

No summary yet.

```dts
export interface CatalogueRow {
    readonly id: string;
    readonly kind: RuleKind;
    readonly goal: string;
    readonly severity: 'error' | 'warn';
    readonly needs: RuleNeeds;
    readonly fix: RuleFix;
    readonly engine: RuleEngine;
    readonly presets: readonly PresetName[];
    readonly host: readonly LintHost[];
    readonly internal: readonly InternalSetting[];
    readonly requires?: readonly CompilerFlagNeed[];
    readonly messages: Readonly<Record<string, CatalogueMessage>>;
    readonly status: 'built' | 'backlog';
    readonly renamedFrom?: string;
    readonly docRow: string;
}
```

## Examples

No examples yet.
