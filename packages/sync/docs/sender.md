# Sender

Writes items into a channel and closes it.

```dts
export interface Sender<T extends Item> {
    readonly send: (value: T, options?: SendOptions) => Promise<boolean>;
    readonly trySend: (value: T) => boolean;
    readonly close: (options?: CloseOptions) => boolean;
    readonly closed: boolean;
    readonly closeReason: unknown;
}
```

## Examples

No examples yet.
