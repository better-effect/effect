# Receiver

Reads items from a channel until the queue ends.

```dts
export interface Receiver<T extends Item> extends AsyncIterable<T> {
    readonly receive: (options?: ReceiveOptions) => Promise<T | undefined>;
    readonly tryReceive: () => T | undefined;
    readonly tryReceiveAll: (options?: TryReceiveAllOptions) => T[];
    readonly size: number;
    readonly done: Promise<void>;
    readonly closed: boolean;
    readonly closeReason: unknown;
}
```

## Examples

No examples yet.
