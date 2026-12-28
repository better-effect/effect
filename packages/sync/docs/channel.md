# channel

## `channel`

Makes a bounded queue that stores at most `capacity` items.

```dts
export declare const channel: <T extends Item>(capacity: number, options?: ChannelOptions) => Channel<T>;
```

## `Channel`

A bounded queue with a fixed capacity, a sender and a receiver.

```dts
export interface Channel<T extends Item> extends Sender<T>, Receiver<T> {
    readonly capacity: number;
}
```

## Examples

No examples yet.
