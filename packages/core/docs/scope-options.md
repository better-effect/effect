# ScopeOptions

The options of `scope`: how its children end and how long it waits for them.

```dts
export interface ScopeOptions {
    readonly onExit?: 'abort' | 'join';
    readonly abandonAfter?: number;
}
```

## Examples

No examples yet.
