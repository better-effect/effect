# KnownName

A better-effect export that the migration can import.

```dts
export interface KnownName {
    readonly name: string;
    readonly from: Exclude<TargetPackage, 'platform'>;
    readonly typeOnly: boolean;
}
```

## Examples

No examples yet.
