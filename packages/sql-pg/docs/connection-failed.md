# ConnectionFailed

The database could not be reached or the connection was lost; safe to repeat.

```dts
export declare class ConnectionFailed extends ConnectionFailed_base<DatabaseFailureFields> {
    readonly transient = true;
    toJSON(): DatabaseFailureJSON<'ConnectionFailed'>;
}
```

## Examples

No examples yet.
