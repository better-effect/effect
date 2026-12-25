# StoredEntry

One outcome that `memo` writes to a persistent store, with the time when it expires.

```dts
export type StoredEntry = {
    readonly kind: 'ok';
    readonly value: unknown;
    readonly expiresAt: number | null;
} | {
    readonly kind: 'failure';
    readonly error: unknown;
    readonly expiresAt: number | null;
};
```

## Examples

No examples yet.
