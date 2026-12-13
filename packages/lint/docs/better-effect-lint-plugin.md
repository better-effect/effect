# BetterEffectLintPlugin

No summary yet.

```dts
export interface BetterEffectLintPlugin {
    readonly meta: {
        readonly name: '@better-effect/lint';
        readonly version: string;
    };
    readonly rules: Readonly<Record<RuleName, RuleModule>>;
    readonly configs: {
        readonly recommended: readonly BetterEffectConfigEntry[];
        readonly all: readonly BetterEffectConfigEntry[];
        readonly strict: readonly BetterEffectConfigEntry[];
        readonly 'migrate-from-effect': readonly BetterEffectConfigEntry[];
    };
}
```

## Examples

No examples yet.
