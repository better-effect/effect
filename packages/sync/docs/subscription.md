# Subscription

Reads every message of a topic from its own position until it is disposed or the topic ends.

```dts
export interface Subscription<T extends Item> extends Disposable, AsyncIterable<T> {
    readonly receive: (options?: ReceiveOptions) => Promise<T | undefined>;
    readonly tryReceive: () => T | undefined;
    readonly tryReceiveAll: (options?: TryReceiveAllOptions) => T[];
    readonly size: number;
    readonly closeReason: unknown;
}
```

## Examples

No examples yet.
