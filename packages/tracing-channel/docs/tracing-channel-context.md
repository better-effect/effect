# TracingChannelContext

The object that a subscriber gets with each event of one op.

```dts
export interface TracingChannelContext {
    readonly name: string;
    readonly attempt: number;
    outcome?: Result<unknown, unknown>['kind'];
    result?: unknown;
    error?: unknown;
}
```

## Examples

No examples yet.
