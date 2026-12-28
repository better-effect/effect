# FlagFilteredEntries

The config entries that stay after the flag filter, and the rules that it left out.

```dts
export interface FlagFilteredEntries {
    readonly entries: readonly FlatConfigEntry[];
    readonly leftOut: readonly LeftOutRule[];
}
```

## Examples

No examples yet.
