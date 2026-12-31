# BetterEffectLintPlugin

The shape of the lint plugin, with its rules and preset configs.

```dts
export interface BetterEffectLintPlugin {
    readonly meta: {
        readonly name: '@better-effect/lint';
        readonly version: string;
    };
    readonly rules: Readonly<Record<RuleName, RuleModule>>;
    readonly configs: {
        readonly recommended: readonly BetterEffectConfigEntry[];
        readonly 'recommended-type-checked': readonly BetterEffectConfigEntry[];
        readonly strict: readonly BetterEffectConfigEntry[];
        readonly 'strict-type-checked': readonly BetterEffectConfigEntry[];
        readonly 'migrate-from-effect': readonly BetterEffectConfigEntry[];
        readonly adopt: readonly BetterEffectConfigEntry[];
    };
}
```

## Examples

No examples yet.
