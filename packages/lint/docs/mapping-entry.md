# MappingEntry

No summary yet.

```dts
export interface MappingEntry {
    readonly key: string;
    readonly module: string;
    readonly member: string;
    readonly kind: 'value' | 'type';
    readonly replacement: string;
    readonly target: TargetPackage;
    readonly introduces: readonly string[];
    readonly fix: FixKind;
    readonly rule: RuleID;
    readonly anchor: GuideAnchor;
    readonly dual: boolean;
    readonly ownsCallbackReturns: boolean;
    readonly group: GroupID;
    readonly outcome: SiteOutcome;
    readonly confidence: Confidence;
    readonly deviations: readonly string[];
    readonly semantics: readonly string[];
    readonly decisions: readonly string[];
    readonly testOnlyIntroduces: readonly string[];
    readonly source: string;
}
```

## Examples

No examples yet.
