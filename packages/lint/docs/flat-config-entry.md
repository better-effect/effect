# FlatConfigEntry

One entry of an ESLint flat config.

```dts
export interface FlatConfigEntry {
    readonly name: string;
    readonly files?: readonly string[];
    readonly plugins: Readonly<Record<string, YagniPlugin>>;
    readonly rules: Readonly<Record<string, RuleEntry>>;
}
```

## Examples

No examples yet.
