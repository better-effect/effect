# YagniPlugin

The lint plugin object that the package exports.

```dts
export interface YagniPlugin {
    readonly meta: {
        readonly name: string;
        readonly version: string;
    };
    readonly rules: Readonly<Record<string, YagniRule>>;
    readonly configs: Readonly<Record<PresetName, readonly FlatConfigEntry[]>>;
    readonly borrowed: Borrowed;
}
```

## Examples

No examples yet.
