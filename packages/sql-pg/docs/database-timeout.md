# DatabaseTimeout

A statement or a lock wait ran out of time; safe to repeat.

```dts
export declare class DatabaseTimeout extends DatabaseTimeout_base<DatabaseFailureFields> {
    readonly transient = true;
    toJSON(): DatabaseFailureJSON<'DatabaseTimeout'>;
}
```

## Examples

No examples yet.
