# Deadlock

The database ended this transaction to break a deadlock.

```dts
export declare class Deadlock extends Deadlock_base<DatabaseFailureFields> {
    toJSON(): DatabaseFailureJSON<'Deadlock'>;
}
```

## Examples

No examples yet.
